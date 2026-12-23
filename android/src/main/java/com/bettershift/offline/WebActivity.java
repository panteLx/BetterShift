package com.bettershift.offline;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import android.os.Bundle;
import android.content.Intent;
import android.net.Uri;
import android.webkit.*;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import android.widget.*;
import android.view.*;
public final class WebActivity extends Activity {
 private WebView web;
 private String base;
 private final ExecutorService updateWork=Executors.newSingleThreadExecutor();
 private final Handler ui=new Handler(Looper.getMainLooper());
 private WebResourceCache cache;
 private android.widget.FrameLayout root;
 private void showConnectionError(){
   if(isFinishing()||isDestroyed())return;
   new AlertDialog.Builder(this).setTitle("BetterShift unavailable")
     .setMessage("Open the dashboard online at least once to save its interface and calendars for offline use. If already cached, retry after checking the server address.")
     .setPositiveButton("Retry",(d,w)->web.loadUrl(base+"/"))
     .setNegativeButton("Server settings",(d,w)->finish()).show();
 }
 @Override public void onCreate(Bundle b){
 super.onCreate(b);
 base=getSharedPreferences("bettershift-mobile",MODE_PRIVATE).getString("base","");
 if(base.isEmpty()){finish();return;}
 cache=new WebResourceCache(this,base);
 root=new android.widget.FrameLayout(this);
 web=new WebView(this);
 WebSettings s=web.getSettings();
 s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);
 s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
 CookieManager.getInstance().setAcceptCookie(true);
 // Install the offline transport before the site's React bundle and auth client execute.
 if(WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)){
   try(InputStream in=getAssets().open("bettershift-offline.js")){
     ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buf=new byte[8192];int n;
     while((n=in.read(buf))!=-1)out.write(buf,0,n);
     WebViewCompat.addDocumentStartJavaScript(web,out.toString("UTF-8"),Collections.singleton(base));
     try(InputStream roster=getAssets().open("roster-import.js")){
       ByteArrayOutputStream js=new ByteArrayOutputStream();
       while((n=roster.read(buf))!=-1)js.write(buf,0,n);
       WebViewCompat.addDocumentStartJavaScript(web,js.toString("UTF-8"),Collections.singleton(base));
     }
     if(WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))
       WebViewCompat.addWebMessageListener(web,"RosterScanner",Collections.singleton(base),
         (view,message,origin,mainFrame,reply)->{
           if(mainFrame && "pick".equals(message.getData()) && !isFinishing()){
             Intent picker=new Intent(Intent.ACTION_OPEN_DOCUMENT);
             picker.setType("image/*");picker.addCategory(Intent.CATEGORY_OPENABLE);
             startActivityForResult(picker,601);
           }
         });
   }catch(Exception e){Toast.makeText(this,"Offline transport could not initialize",Toast.LENGTH_LONG).show();}
 }else{
   Toast.makeText(this,"Update Android System WebView for offline editing support",Toast.LENGTH_LONG).show();
 }
 web.setWebChromeClient(new WebChromeClient());
 web.setWebViewClient(new WebViewClient(){
 @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest request){
   return cache.intercept(request);
 }
 @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
 Uri u=r.getUrl();
 if(cache.sameOrigin(u))return false;
 if("https".equals(u.getScheme()))try{startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(Exception ignored){}
 return true;
 }
 @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){
   if(r.isForMainFrame())showConnectionError();
 }
 @Override public void onReceivedHttpError(WebView v,WebResourceRequest r,WebResourceResponse e){
   if(r.isForMainFrame() && e.getStatusCode()>=500)showConnectionError();
 }
 });
 root.addView(web,new android.widget.FrameLayout.LayoutParams(-1,-1));setContentView(root);
 // Keep the original web UI full screen, including when the connection is lost.
 web.loadUrl(base+"/");
 checkSignedUpdates();
 }
 @Override protected void onActivityResult(int request,int result,Intent data){
   super.onActivityResult(request,result,data);
   if(request!=601||result!=RESULT_OK||data==null||data.getData()==null)return;
   try{
     com.google.mlkit.vision.common.InputImage image=com.google.mlkit.vision.common.InputImage.fromFilePath(this,data.getData());
     com.google.mlkit.vision.text.TextRecognizer recognizer=com.google.mlkit.vision.text.TextRecognition.getClient(
       com.google.mlkit.vision.text.latin.TextRecognizerOptions.DEFAULT_OPTIONS);
     recognizer.process(image).addOnSuccessListener(resultText->{
       org.json.JSONArray words=new org.json.JSONArray();
       for(com.google.mlkit.vision.text.Text.TextBlock block:resultText.getTextBlocks())
         for(com.google.mlkit.vision.text.Text.Line line:block.getLines())
           for(com.google.mlkit.vision.text.Text.Element element:line.getElements()){
             android.graphics.Rect r=element.getBoundingBox();if(r==null)continue;
             try{words.put(new org.json.JSONObject().put("text",element.getText()).put("x",r.centerX()).put("y",r.centerY()).put("h",r.height()));}catch(Exception ignored){}
           }
       if(!isDestroyed()&&web!=null&&cache.sameOrigin(Uri.parse(web.getUrl())))
         web.evaluateJavascript("window.__rosterOCR && window.__rosterOCR("+words.toString()+")",null);
     }).addOnFailureListener(e->Toast.makeText(this,"OCR failed: "+e.getMessage(),Toast.LENGTH_LONG).show())
       .addOnCompleteListener(t->recognizer.close());
   }catch(Exception e){Toast.makeText(this,"Unable to read image",Toast.LENGTH_LONG).show();}
 }
 private void checkSignedUpdates(){
   SharedPreferences prefs=getSharedPreferences("bettershift-mobile",MODE_PRIVATE);
   long now=System.currentTimeMillis();
   if(now-prefs.getLong("lastUpdateCheck",0)<12L*60*60*1000) return;
   updateWork.execute(()->{
     try{
       UpdateChecker.Update newer=UpdateChecker.check(this);
       prefs.edit().putLong("lastUpdateCheck",System.currentTimeMillis()).apply();
       if(newer==null||prefs.getInt("dismissedUpdateCode",0)==newer.versionCode)return;
       ui.post(()->{
         if(isFinishing()||isDestroyed())return;
         new AlertDialog.Builder(this)
           .setTitle("BetterShift Android update available")
           .setMessage(newer.releaseName+"\\nA newer release-signed APK is available on GitHub. Android will verify the signing certificate before upgrading.")
           .setPositiveButton("Download",(d,w)->{
             try{startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(newer.downloadUrl)));}
             catch(Exception e){Toast.makeText(this,"Could not open the APK link",Toast.LENGTH_LONG).show();}
           })
           .setNegativeButton("Later",(d,w)->prefs.edit().putInt("dismissedUpdateCode",newer.versionCode).apply())
           .show();
       });
     }catch(Exception ignored){ /* Offline or private releases: do not interrupt web use. */ }
   });
 }
 @Override protected void onResume(){super.onResume();if(web!=null)web.evaluateJavascript("window.__betterShiftSyncNow && window.__betterShiftSyncNow()",null);}
 @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else finish();}
 @Override protected void onDestroy(){CookieManager.getInstance().flush();if(web!=null)web.destroy();updateWork.shutdown();super.onDestroy();}
}
