package com.bettershift.offline;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.net.URI;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/** Offline-first shift editor. Changes are durable before any network attempt. */
public final class MainActivity extends Activity {
    private OfflineStore store;
    private SharedPreferences prefs;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private final AtomicBoolean syncing = new AtomicBoolean(false);
    private ConnectivityManager connectivity;
    private ConnectivityManager.NetworkCallback networkCallback;
    private Spinner calendarSpinner;
    private ListView shiftList;
    private TextView status;
    private Button addButton;
    private final List<JSONObject> shownCalendars = new ArrayList<>();
    private final List<JSONObject> shownShifts = new ArrayList<>();
    private String calendarId = "";
    private String lastMessage = "Offline cache ready";

    private int dp(int value) { return (int) (value * getResources().getDisplayMetrics().density + .5f); }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        prefs = getSharedPreferences("bettershift-mobile", MODE_PRIVATE);
        store = new OfflineStore(this);
        BackgroundSyncService.schedule(this);
        buildUi();
        refreshUi();
        showSetup();
        if (saved == null && !base().isEmpty()) openWeb();
    }
    private View legacyRoot;
    private android.webkit.WebView setupWeb;
    private androidx.webkit.JavaScriptReplyProxy setupReply;
    private static final String SETUP_ORIGIN="https://appassets.androidplatform.net";
    private static final String SETUP_PAGE=SETUP_ORIGIN+"/assets/server-connection.html";
    private void sendSetupState(String notice,String error){
        if(setupReply==null)return;
        try{
            JSONObject state=new JSONObject().put("base",base()).put("pending",store.pendingCount())
              .put("dark",prefs.getBoolean("dark",(getResources().getConfiguration().uiMode&48)==32));
            if(notice!=null)state.put("message",notice);
            if(error!=null)state.put("error",error);
            setupReply.postMessage(state.toString());
        }catch(Exception ignored){}
    }
    private void showSetup(){
        if(isFinishing()||isDestroyed())return;
        setupStatus=null;
        if(setupWeb!=null){
            if(setupWeb.getParent() instanceof ViewGroup)((ViewGroup)setupWeb.getParent()).removeView(setupWeb);
            setContentView(setupWeb);sendSetupState(null,null);return;
        }
        if(!androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.WEB_MESSAGE_LISTENER)){
            showNativeSetup();return;
        }
        try(java.io.InputStream ignored=getAssets().open("server-connection.js")){}catch(Exception missing){showNativeSetup();return;}
        final androidx.webkit.WebViewAssetLoader loader=new androidx.webkit.WebViewAssetLoader.Builder()
            .addPathHandler("/assets/",new androidx.webkit.WebViewAssetLoader.AssetsPathHandler(this)).build();
        setupWeb=new android.webkit.WebView(this);
        android.webkit.WebSettings settings=setupWeb.getSettings();
        settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(false);
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);
        settings.setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        setupWeb.setWebViewClient(new android.webkit.WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(android.webkit.WebView v,android.webkit.WebResourceRequest request){return !SETUP_PAGE.equals(request.getUrl().toString());}
            @Override public android.webkit.WebResourceResponse shouldInterceptRequest(android.webkit.WebView v,android.webkit.WebResourceRequest request){
                String url=request.getUrl().toString();
                if(url.equals(SETUP_PAGE)||url.equals(SETUP_ORIGIN+"/assets/server-connection.js")||url.equals(SETUP_ORIGIN+"/assets/server-connection.css")){
                    android.webkit.WebResourceResponse response=loader.shouldInterceptRequest(request.getUrl());if(response!=null)return response;
                }
                return new android.webkit.WebResourceResponse("text/plain","UTF-8",403,"Forbidden",java.util.Collections.emptyMap(),new java.io.ByteArrayInputStream(new byte[0]));
            }
        });
        androidx.webkit.WebViewCompat.addWebMessageListener(setupWeb,"ServerConnection",java.util.Collections.singleton(SETUP_ORIGIN),(view,msg,origin,mainFrame,reply)->{
            if(!mainFrame||!SETUP_ORIGIN.equals(origin.toString())||!SETUP_PAGE.equals(view.getUrl())||isFinishing()||isDestroyed())return;
            setupReply=reply;
            try{
                JSONObject data=new JSONObject(msg.getData());
                switch(data.optString("action")){
                    case "init":sendSetupState(null,null);break;
                    case "theme":prefs.edit().putBoolean("dark",data.optBoolean("dark")).apply();sendSetupState(null,null);break;
                    case "connect":{
                        String next=checkedServer(data.optString("address"));
                        if(!next.equals(base())){
                            if(store.pendingCount()!=0){sendSetupState(null,"Sync or resolve outstanding edits before changing servers.");return;}
                            store.clearAll();prefs.edit().remove("accountKey").putString("base",next).apply();calendarId="";refreshUi();
                        }
                        message("Server saved. Opening BetterShift.");sendSetupState(null,null);openWeb();break;
                    }
                    case "legacy":if(store.pendingCount()>0)setContentView(legacyRoot);break;
                    case "updates":checkForUpdates(true);break;
                    case "clear":
                        if(store.pendingCount()!=0){sendSetupState(null,"Cannot clear cache while offline edits are pending.");return;}
                        store.clearAll();prefs.edit().remove("accountKey").apply();calendarId="";refreshUi();
                        message("Legacy cache cleared. Web offline data is unchanged.");sendSetupState("Legacy cache cleared. Web offline data is unchanged.",null);break;
                    default:break;
                }
            }catch(Exception e){sendSetupState(null,e.getMessage()==null?"Unable to save server address.":e.getMessage());}
        });
        setContentView(setupWeb);setupWeb.loadUrl(SETUP_PAGE);
    }
    private void configureServer(){
        showSetup();
        if(setupWeb==null)configureNativeServer();
    }

    private TextView setupStatus;
    private void openWeb(){startActivity(new Intent(this, WebActivity.class));}
    private void showNativeSetup(){
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(24),dp(32),dp(24),dp(20));
        TextView title = new TextView(this);
        title.setText("BetterShift"); title.setTextSize(28); root.addView(title);
        setupStatus = new TextView(this); root.addView(setupStatus);
        button(base().isEmpty() ? "Connect to server" : "Open BetterShift",root,v->{
            if(base().isEmpty())configureServer();else openWeb();
        });
        button("Server address",root,v->configureServer());
        button("Check for APK updates",root,v->checkForUpdates(true));
        if(store.pendingCount()>0){
            TextView warning=new TextView(this);
            warning.setText("Pending changes from an older native version. Sync or resolve these before migrating.");
            root.addView(warning);
            button("Resolve legacy pending changes",root,v->setContentView(legacyRoot));
        }
        setContentView(root);
        updateStatus();
    }

    private Button button(String label, LinearLayout parent, View.OnClickListener onClick) {
        Button b = new Button(this);
        b.setText(label);
        parent.addView(b);
        b.setOnClickListener(onClick);
        return b;
    }

    private LinearLayout grid, presetsBar;
    private TextView period, summary;
    private LocalDate selectedDay = LocalDate.now();
    private LocalDate anchor = LocalDate.now();
    private String mode = "Month";
    private String armed = "";
    private int ink, paper, line, panel;
    private int brand = 0xff2563eb;
    private TextView label(String value, int size) {
        TextView t = new TextView(this); t.setText(value); t.setTextSize(size); t.setTextColor(ink); return t;
    }
    private android.graphics.drawable.GradientDrawable shape(int fill, int stroke, int radius) {
        android.graphics.drawable.GradientDrawable d = new android.graphics.drawable.GradientDrawable();
        d.setColor(fill); d.setCornerRadius(dp(radius)); if(stroke != 0) d.setStroke(dp(1),stroke); return d;
    }
    private Button control(String value, LinearLayout parent, Runnable action) {
        Button t = new Button(this); t.setText(value); t.setAllCaps(false); t.setTextSize(13);
        t.setTextColor(ink); t.setMinWidth(0); t.setMinimumWidth(0); t.setPadding(dp(8),0,dp(8),0);
        t.setBackground(shape(paper,line,8));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-2,dp(40)); p.setMargins(dp(2),dp(2),dp(2),dp(2));
        parent.addView(t,p); t.setOnClickListener(v -> action.run()); return t;
    }
    private LinearLayout horizontal(LinearLayout parent) {
        LinearLayout r = new LinearLayout(this); r.setGravity(android.view.Gravity.CENTER_VERTICAL); parent.addView(r,new LinearLayout.LayoutParams(-1,-2)); return r;
    }
    private void buildUi() {
        boolean dark = prefs.getBoolean("dark", (getResources().getConfiguration().uiMode & 48)==32);
        ink=dark?0xfff2f4f7:0xff101828; paper=dark?0xff0c111b:0xffffffff;
        line=dark?0xff29334a:0xffe4e7ec; panel=dark?0xff141b28:0xfffafbfc;
        LinearLayout root = new LinearLayout(this); root.setOrientation(1); root.setBackgroundColor(paper);
        root.setPadding(dp(8),dp(8),dp(8),dp(8));
        LinearLayout header=horizontal(root);
        TextView logo=label("▦",24); logo.setTextColor(-1); logo.setGravity(17); logo.setBackground(shape(brand,0,7));
        header.addView(logo,new LinearLayout.LayoutParams(dp(34),dp(34)));
        calendarSpinner=new Spinner(this); calendarSpinner.setBackgroundTintList(android.content.res.ColorStateList.valueOf(ink));
        header.addView(calendarSpinner,new LinearLayout.LayoutParams(0,dp(48),1));
        control("Web",header,()->{if(base().isEmpty())configureServer();else openWeb();});
        control("↻",header,()->syncNow());
        control("⚙",header,()->new AlertDialog.Builder(this).setTitle("BetterShift settings").setItems(new String[]{"Server","Sign in","Sync now","Check for APK updates","Toggle dark mode"},(d,i)->{
            if(i==0)configureServer(); if(i==1)launchLogin(); if(i==2)syncNow(); if(i==3)checkForUpdates(true); if(i==4){prefs.edit().putBoolean("dark",!dark).apply();recreate();}
        }).show());
        status=label("",11); status.setPadding(dp(4),dp(4),dp(4),dp(6)); root.addView(status);
        LinearLayout nav=horizontal(root); period=label("",19); period.setTypeface(null,1); nav.addView(period,new LinearLayout.LayoutParams(0,-2,1));
        control("‹",nav,()->step(-1)); control("›",nav,()->step(1)); control("Today",nav,()->{anchor=selectedDay=LocalDate.now();refreshShifts();});
        LinearLayout modes=horizontal(root);
        for(String m:new String[]{"Month","Week","List"}) {Button t=control(m,modes,()->{mode=m;refreshShifts();}); t.setLayoutParams(new LinearLayout.LayoutParams(0,dp(38),1));}
        ScrollView scroll=new ScrollView(this); grid=new LinearLayout(this);grid.setOrientation(1);scroll.addView(grid);root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        android.widget.HorizontalScrollView hs=new android.widget.HorizontalScrollView(this);presetsBar=new LinearLayout(this);hs.addView(presetsBar);root.addView(hs);
        LinearLayout footer=horizontal(root); footer.setBackgroundColor(panel);summary=label("",13);footer.addView(summary,new LinearLayout.LayoutParams(0,dp(48),1));summary.setGravity(19);
        addButton=control("+",footer,()->editShift(null));addButton.setTextColor(-1);addButton.setBackground(shape(brand,0,10));
        calendarSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
            public void onItemSelected(AdapterView<?> p,View v,int pos,long id){if(pos<shownCalendars.size()){String next=shownCalendars.get(pos).optString("id");if(!next.equals(calendarId))armed="";calendarId=next;refreshShifts();}}
            public void onNothingSelected(AdapterView<?> p){}
        });
        legacyRoot=root;
        setContentView(root);
    }
    private void step(int n){anchor=mode.equals("Week")?anchor.plusWeeks(n):anchor.plusMonths(n);selectedDay=anchor;refreshShifts();}
    private String dayKey(JSONObject s){String d=s.optString("date");return d.length()>=10?d.substring(0,10):d;}
    private int shiftColor(JSONObject s){try{return android.graphics.Color.parseColor(s.optString("color","#2563eb"));}catch(Exception e){return brand;}}
    private List<JSONObject> dayShifts(LocalDate d){List<JSONObject> out=new ArrayList<>();for(JSONObject s:shownShifts)if(dayKey(s).equals(d.toString()))out.add(s);return out;}
    private void openDay(LocalDate day){
        selectedDay=day;
        if(!armed.isEmpty()){
            for(JSONObject p:store.presets(calendarId))if(armed.equals(p.optString("id"))){
                try{JSONObject obj=new JSONObject();for(String k:new String[]{"title","startTime","endTime","color","notes","isAllDay"})if(p.has(k))obj.put(k,p.get(k));obj.put("calendarId",calendarId);obj.put("date",day.toString());obj.put("presetId",armed);store.create(obj);refreshShifts();syncNow();return;}catch(Exception e){toast(e.getMessage());}
            }
        }
        refreshShifts();
        List<JSONObject> items=dayShifts(day);List<String> labels=new ArrayList<>();
        for(JSONObject s:items)labels.add(s.optString("title")+" · "+s.optString("startTime")+"–"+s.optString("endTime")+
            (s.optJSONArray("signups")==null?"":" · "+s.optJSONArray("signups").length()+" signed up")+
            (s.optBoolean("_signupPending")?" · pending":""));
        AlertDialog.Builder dialog=new AlertDialog.Builder(this).setTitle(day.format(java.time.format.DateTimeFormatter.ofPattern("EEE, d MMM yyyy")));
        if(items.isEmpty())dialog.setMessage("No shifts");else dialog.setItems(labels.toArray(new String[0]),(d,i)->shiftActions(items.get(i)));
        if(allowed(activeCalendar(),"createShift"))dialog.setPositiveButton("+ Shift",(d,i)->editShift(null));
        dialog.setNegativeButton("Close",null).show();
    }
    private String signedInUserId() {
        String identity = prefs.getString("accountKey", "");
        int split = identity.lastIndexOf('|');
        return split >= 0 && split + 1 < identity.length() ? identity.substring(split + 1) : "";
    }

    private boolean canSignUpSelf() {
        JSONObject cal = activeCalendar();
        if (cal == null || !cal.optBoolean("signupsEnabled")) return false;
        if (cal.has("canSignUpSelf")) return cal.optBoolean("canSignUpSelf", false);
        return allowed(cal, "signUpSelf"); // Older BetterShift servers expose capabilities but not this derived flag.
    }

    private boolean signedUp(JSONObject shift, String id) {
        JSONArray members = shift.optJSONArray("signups");
        if (members == null) return false;
        for (int i = 0; i < members.length(); i++) {
            JSONObject member = members.optJSONObject(i);
            if (member != null && id.equals(member.optString("id"))) return true;
        }
        return false;
    }

    private void queueMySignup(JSONObject shift, boolean desired) {
        if (!canSignUpSelf()) { toast("This calendar does not allow self signups"); return; }
        String userId = signedInUserId();
        if (userId.isEmpty() || "single-user".equals(userId)) {
            toast("Sign in and synchronize once before using offline signups");
            return;
        }
        try {
            store.queueSignup(shift.optString("id"), userId, desired);
            refreshShifts();
            message(desired ? "Signup saved offline; will sync when connected" : "Withdrawal saved offline; will sync when connected");
            syncNow();
        } catch (Exception e) { toast(e.getMessage()); }
    }

    private void shiftActions(JSONObject s) {
        if (s.optString("_offlineStatus").startsWith("conflict:")) { resolveConflict(s); return; }
        String userId = signedInUserId();
        boolean signupAllowed = canSignUpSelf() && !userId.isEmpty() && !"single-user".equals(userId);
        boolean hasSignup = signupAllowed && signedUp(s, userId);
        boolean signupConflict = s.optString("_signupStatus").startsWith("conflict:");
        List<String> actions = new ArrayList<>();
        if (signupAllowed) actions.add(hasSignup ? "Withdraw my signup" : "Sign up for shift");
        if (signupConflict) {
            actions.add("Retry conflicting signup");
            actions.add("Discard pending signup");
        }
        actions.add("Edit shift");
        actions.add("Delete shift");
        String heading = s.optString("title");
        JSONArray members = s.optJSONArray("signups");
        if (members != null) heading += " · " + members.length() + " signed up";
        new AlertDialog.Builder(this).setTitle(heading)
            .setItems(actions.toArray(new String[0]), (dialog, index) -> {
                String choice = actions.get(index);
                if (choice.equals("Sign up for shift")) queueMySignup(s, true);
                else if (choice.equals("Withdraw my signup")) queueMySignup(s, false);
                else if (choice.equals("Retry conflicting signup")) {
                    store.retrySignup(s.optString("id"), userId);
                    refreshShifts();
                    syncNow();
                } else if (choice.equals("Discard pending signup")) {
                    store.signupSynced(s.optString("id"), userId);
                    refreshShifts();
                    syncNow();
                } else if (choice.equals("Edit shift")) editShift(s);
                else if (choice.equals("Delete shift")) confirmDelete(s);
            }).setNegativeButton("Cancel", null).show();
    }
    private void renderCalendar(){
        grid.removeAllViews();presetsBar.removeAllViews();
        period.setText(anchor.format(java.time.format.DateTimeFormatter.ofPattern("MMM yyyy")));
        LocalDate first=anchor.withDayOfMonth(1),last=first.plusMonths(1);
        int count=0;java.util.Set<String> days=new java.util.HashSet<>();long minutes=0;
        for(JSONObject s:shownShifts){String key=dayKey(s);if(key.compareTo(first.toString())>=0&&key.compareTo(last.toString())<0){count++;days.add(key);try{if(!s.optBoolean("isAllDay")){long m=java.time.Duration.between(java.time.LocalTime.parse(s.optString("startTime")),java.time.LocalTime.parse(s.optString("endTime"))).toMinutes();minutes+=m<0?m+1440:m;}}catch(Exception ignored){}}}
        summary.setText(allowed(activeCalendar(),"viewStats")?count+" shifts   ·   "+String.format(Locale.ROOT,"%.1f",minutes/60.0)+" h   ·   "+(first.lengthOfMonth()-days.size())+" free days":"All shifts in "+anchor.getMonth().toString().toLowerCase(Locale.ROOT));
        if(mode.equals("List")){
            for(JSONObject s:shownShifts){String k=dayKey(s);if(k.compareTo(first.toString())<0||k.compareTo(last.toString())>=0)continue;
                TextView t=label(k+"   "+s.optString("title")+"\n"+s.optString("startTime")+" – "+s.optString("endTime")+(s.optJSONArray("signups")==null?"":" · "+s.optJSONArray("signups").length()+" signed up")+(s.optBoolean("_signupPending")?" ◷":""),14);t.setPadding(dp(12),dp(12),dp(12),dp(12));t.setBackground(shape(panel,line,8));grid.addView(t);t.setOnClickListener(v->shiftActions(s));}
        }else{
            LinearLayout weekdays=horizontal(grid);for(String w:new String[]{"Mon","Tue","Wed","Thu","Fri","Sat","Sun"}){TextView t=label(w,11);t.setGravity(17);weekdays.addView(t,new LinearLayout.LayoutParams(0,dp(28),1));}
            LocalDate start=mode.equals("Week")?anchor:first;start=start.minusDays(start.getDayOfWeek().getValue()-1);
            int rows=mode.equals("Week")?1:(first.getDayOfWeek().getValue()-1+first.lengthOfMonth()+6)/7;
            for(int r=0;r<rows;r++){LinearLayout row=horizontal(grid);for(int c=0;c<7;c++){
                LocalDate day=start.plusDays(r*7+c);LinearLayout cell=new LinearLayout(this);cell.setOrientation(1);cell.setPadding(dp(3),dp(3),dp(3),dp(3));
                cell.setBackground(shape(day.equals(selectedDay)?panel:paper,day.equals(selectedDay)?brand:line,5));
                LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,dp(mode.equals("Week")?250:92),1);lp.setMargins(1,1,1,1);row.addView(cell,lp);
                TextView num=label(""+day.getDayOfMonth(),13);if(day.equals(LocalDate.now()))num.setTextColor(brand);else if(!day.getMonth().equals(anchor.getMonth()))num.setAlpha(.45f);cell.addView(num);
                List<JSONObject> entries=dayShifts(day);for(int i=0;i<Math.min(3,entries.size());i++){JSONObject s=entries.get(i);TextView chip=label((s.optString("_offlineOperation").isEmpty()?"":"◷ ")+s.optString("title")+(s.optJSONArray("signups")==null?"":" · "+s.optJSONArray("signups").length())+(s.optBoolean("_signupPending")?" ◷":""),10);chip.setSingleLine(true);chip.setEllipsize(android.text.TextUtils.TruncateAt.END);chip.setTextColor(ink);chip.setBackground(shape(panel,shiftColor(s),4));cell.addView(chip,new LinearLayout.LayoutParams(-1,dp(18)));}
                if(entries.size()>3)cell.addView(label("+"+(entries.size()-3),10));cell.setOnClickListener(v->openDay(day));
            }}
        }
        if(allowed(activeCalendar(),"stampPreset")||allowed(activeCalendar(),"createShift")){
            control(armed.isEmpty()?"Presets":"Clear",presetsBar,()->{armed="";renderCalendar();});
            for(JSONObject p:store.presets(calendarId)){String id=p.optString("id");Button t=control(p.optString("title"),presetsBar,()->{armed=armed.equals(id)?"":id;renderCalendar();});if(armed.equals(id)){t.setTextColor(-1);t.setBackground(shape(shiftColor(p),0,8));}}
        }
        addButton.setEnabled(allowed(activeCalendar(),"createShift"));
    }

    private String base() { return prefs.getString("base", "").trim(); }

    private void refreshUi() {
        shownCalendars.clear();
        shownCalendars.addAll(store.calendars());
        List<String> names = new ArrayList<>();
        int selected = 0;
        for (int i = 0; i < shownCalendars.size(); i++) {
            JSONObject cal = shownCalendars.get(i);
            names.add(cal.optString("name", "Calendar"));
            if (cal.optString("id").equals(calendarId)) selected = i;
        }
        if (names.isEmpty()) names.add("No downloaded calendars");
        calendarSpinner.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, names));
        if (!shownCalendars.isEmpty()) {
            calendarSpinner.setSelection(selected);
            calendarId = shownCalendars.get(selected).optString("id");
        } else calendarId = "";
        refreshShifts();
        updateStatus();
    }

    private void refreshShifts() {
        shownShifts.clear();
        if (!calendarId.isEmpty()) shownShifts.addAll(store.shifts(calendarId));
        shownShifts.sort((a, b) -> {
            String x = a.optString("date") + a.optString("startTime");
            String y = b.optString("date") + b.optString("startTime");
            return x.compareTo(y);
        });
        renderCalendar();
        updateStatus();
    }

    private void updateStatus() {
        status.setText(lastMessage + " · " + store.pendingCount() + " queued");
        if (setupStatus != null) setupStatus.setText(base().isEmpty() ? "Enter your self-hosted BetterShift address." :
            base() + (store.pendingCount()>0 ? "\n" + store.pendingCount() + " legacy changes pending" : "\nOpen the original web dashboard."));
    }

    private void message(String m) {
        lastMessage = m;
        updateStatus();
    }

    private static String checkedServer(String input) throws Exception {
        String candidate = input.trim();
        if (candidate.endsWith("/")) candidate = candidate.substring(0, candidate.length() - 1);
        URI uri = new URI(candidate);
        String scheme = uri.getScheme(), host = uri.getHost();
        if (scheme == null || host == null || uri.getUserInfo() != null || uri.getRawQuery() != null
            || uri.getRawFragment() != null || (uri.getRawPath() != null && !uri.getRawPath().isEmpty())) {
            throw new Exception("Enter a server URL such as https://shifts.example.com");
        }
        if (!"https".equalsIgnoreCase(scheme)) {
            if (!"http".equalsIgnoreCase(scheme)) throw new Exception("Only HTTP and HTTPS are supported");
            String h = host.toLowerCase(Locale.ROOT);
            boolean lan = h.equals("localhost") || h.equals("127.0.0.1") || h.endsWith(".local")
                || h.startsWith("192.168.") || h.startsWith("10.");
            if (h.startsWith("172.")) {
                String[] seg = h.split("\\.");
                if (seg.length > 1) {
                    try { int second = Integer.parseInt(seg[1]); lan |= second >= 16 && second <= 31; }
                    catch (NumberFormatException ignored) { }
                }
            }
            if (!lan) throw new Exception("Use HTTPS for servers outside your local network");
        }
        return candidate;
    }

    private void configureNativeServer() {
        EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(base());
        input.setHint("https://shifts.example.com");
        LinearLayout panel = new LinearLayout(this);
        panel.setPadding(dp(22), dp(6), dp(22), dp(6));
        panel.addView(input, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(58)));
        new AlertDialog.Builder(this).setTitle("BetterShift server").setView(panel)
            .setMessage("Use the address of your self-hosted instance. Plain HTTP is allowed only on a trusted local network.")
            .setPositiveButton("Save", (dialog, which) -> {
                try {
                    String next = checkedServer(input.getText().toString());
                    if (!next.equals(base())) {
                        if (store.pendingCount() != 0) {
                            toast("Sync or discard outstanding edits before changing servers");
                            return;
                        }
                        store.clearAll();
                        prefs.edit().remove("accountKey").putString("base", next).apply();
                        calendarId = "";
                        refreshUi();
                    }
                    message("Server saved. Opening BetterShift.");
                    showSetup();
                    openWeb();
                } catch (Exception ex) { toast(ex.getMessage()); }
            })
            .setNeutralButton("Clear legacy cache", (dialog, which) -> {
                if (store.pendingCount() != 0) {
                    toast("Cannot clear cache while offline edits are pending");
                    return;
                }
                store.clearAll();
                prefs.edit().remove("accountKey").apply();
                calendarId = "";
                refreshUi();
                message("Legacy cache cleared. Web offline data is unchanged.");
                showSetup();
            })
            .setNegativeButton("Cancel", null).show();
    }

    private void launchLogin() {
        if (base().isEmpty()) { configureServer(); return; }
        Intent intent = new Intent(this, LoginActivity.class);
        intent.putExtra("base", base());
        startActivityForResult(intent, 711);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == 711 && resultCode == RESULT_OK) syncNow();
    }

    private void syncNow() {
        if (base().isEmpty()) { message("Configure the server address first"); return; }
        if (!syncing.compareAndSet(false, true)) return;
        message("Synchronizing…");
        work.execute(() -> {
            String result;
            try { result = new SyncClient(base(), store, prefs).sync(); }
            catch (Exception ex) { result = "Sync paused: " + ex.getMessage(); }
            syncing.set(false);
            final String outcome = result;
            ui.post(() -> {
                if (isFinishing() || isDestroyed()) return;
                lastMessage = outcome;
                refreshUi();
            });
        });
    }

    private JSONObject activeCalendar() {
        for (JSONObject c : shownCalendars) if (calendarId.equals(c.optString("id"))) return c;
        return null;
    }

    private static boolean allowed(JSONObject cal, String cap) {
        if (cal == null) return false;
        JSONArray caps = cal.optJSONArray("capabilities");
        if (caps == null) return false;
        for (int i = 0; i < caps.length(); i++) if (cap.equals(caps.optString(i))) return true;
        return false;
    }

    private EditText field(LinearLayout panel, String hint, String value) {
        EditText input = new EditText(this);
        input.setHint(hint);
        input.setText(value);
        input.setSingleLine(true);
        panel.addView(input);
        return input;
    }

    private static boolean validTime(String s) {
        if (!s.matches("\\d\\d:\\d\\d")) return false;
        int h = Integer.parseInt(s.substring(0, 2)), m = Integer.parseInt(s.substring(3));
        return h >= 0 && h <= 23 && m >= 0 && m <= 59;
    }

    private void editShift(JSONObject existing) {
        JSONObject cal = activeCalendar();
        if (cal == null) return;
        if (existing != null && (existing.optBoolean("syncedFromExternal") || !existing.isNull("externalSyncId") && existing.has("externalSyncId"))) {
            toast("Externally synchronized shifts are read-only");
            return;
        }
        boolean create = existing == null;
        boolean stampOnly = create && !allowed(cal, "createShift");
        if (stampOnly && !allowed(cal, "stampPreset")) {
            toast("You do not have permission to create shifts in this calendar");
            return;
        }
        if (!create && existing.optString("_offlineStatus").startsWith("conflict:")) {
            resolveConflict(existing);
            return;
        }

        ScrollView scroll = new ScrollView(this);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(22), dp(8), dp(22), dp(8));
        scroll.addView(panel);
        String today = selectedDay.toString();
        EditText date = field(panel, "Date (YYYY-MM-DD)", create ? today : existing.optString("date", today));
        date.setOnClickListener(v -> {
            try {
                LocalDate parsed = LocalDate.parse(date.getText().toString());
                new DatePickerDialog(this, (picker, year, month, day) ->
                    date.setText(String.format(Locale.ROOT, "%04d-%02d-%02d", year, month+1, day)),
                    parsed.getYear(), parsed.getMonthValue()-1, parsed.getDayOfMonth()).show();
            } catch (Exception ignored) { }
        });
        EditText title = field(panel, "Shift title", create ? "" : existing.optString("title"));
        EditText start = field(panel, "Start time (HH:mm)", create ? "08:00" : existing.optString("startTime", "08:00"));
        EditText end = field(panel, "End time (HH:mm)", create ? "16:00" : existing.optString("endTime", "16:00"));
        EditText notes = field(panel, "Notes", create ? "" : existing.optString("notes"));
        EditText color = field(panel, "Color (#RRGGBB)", create ? cal.optString("color", "#3b82f6") : existing.optString("color", "#3b82f6"));
        CheckBox allDay = new CheckBox(this);
        allDay.setText("All-day shift");
        allDay.setChecked(!create && existing.optBoolean("isAllDay"));
        panel.addView(allDay);

        List<JSONObject> presets = store.presets(calendarId);
        List<String> choices = new ArrayList<>();
        choices.add("Custom shift (no preset)");
        for (JSONObject p : presets) choices.add(p.optString("title", "Preset"));
        Spinner presetChoice = new Spinner(this);
        presetChoice.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, choices));
        panel.addView(presetChoice);
        boolean[] firstChoice = {true};
        presetChoice.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                if (firstChoice[0]) { firstChoice[0] = false; return; }
                if (position > 0 && position <= presets.size()) {
                    JSONObject p = presets.get(position - 1);
                    title.setText(p.optString("title"));
                    start.setText(p.optString("startTime", "08:00"));
                    end.setText(p.optString("endTime", "16:00"));
                    notes.setText(p.optString("notes"));
                    color.setText(p.optString("color", "#3b82f6"));
                    allDay.setChecked(p.optBoolean("isAllDay"));
                }
            }
            @Override public void onNothingSelected(AdapterView<?> parent) { }
        });
        if (stampOnly) {
            title.setEnabled(false);
            start.setEnabled(false);
            end.setEnabled(false);
            notes.setEnabled(false);
            color.setEnabled(false);
            allDay.setEnabled(false);
        }
        if (!create && existing.has("presetId")) {
            String chosen = existing.optString("presetId");
            for (int i = 0; i < presets.size(); i++)
                if (chosen.equals(presets.get(i).optString("id"))) presetChoice.setSelection(i + 1);
        }

        new AlertDialog.Builder(this)
            .setTitle(create ? "New shift (saved offline)" : "Edit shift (saved offline)")
            .setView(scroll)
            .setPositiveButton("Save", (dialog, which) -> {
                try {
                    LocalDate.parse(date.getText().toString().trim());
                    String chosenStart = start.getText().toString().trim();
                    String chosenEnd = end.getText().toString().trim();
                    if (!allDay.isChecked() && (!validTime(chosenStart) || !validTime(chosenEnd))) {
                        toast("Use 24-hour HH:mm times"); return;
                    }
                    String shiftTitle = title.getText().toString().trim();
                    if (shiftTitle.isEmpty()) { toast("Shift title is required"); return; }
                    int presetIndex = presetChoice.getSelectedItemPosition();
                    if (stampOnly && presetIndex == 0) { toast("Select an existing preset"); return; }
                    JSONObject obj = create ? new JSONObject() : new JSONObject(existing.toString());
                    obj.put("calendarId", calendarId);
                    obj.put("date", date.getText().toString().trim());
                    obj.put("title", shiftTitle);
                    obj.put("startTime", allDay.isChecked() ? "00:00" : chosenStart);
                    obj.put("endTime", allDay.isChecked() ? "23:59" : chosenEnd);
                    obj.put("notes", notes.getText().toString());
                    obj.put("color", color.getText().toString().trim());
                    obj.put("isAllDay", allDay.isChecked());
                    if (presetIndex > 0) obj.put("presetId", presets.get(presetIndex - 1).optString("id"));
                    if (create) store.create(obj);
                    else store.edit(obj);
                    refreshShifts();
                    message("Saved locally; waiting to sync");
                    syncNow();
                } catch (Exception ex) { toast("Could not save: " + ex.getMessage()); }
            })
            .setNegativeButton("Cancel", null).show();
    }

    private void confirmDelete(JSONObject shift) {
        if (shift.optBoolean("syncedFromExternal") ||
            (shift.has("externalSyncId") && !shift.isNull("externalSyncId"))) {
            toast("Externally synchronized shifts are read-only");
            return;
        }
        new AlertDialog.Builder(this).setTitle("Delete this shift?")
            .setMessage("The deletion is queued locally and sent to the server when connected.")
            .setPositiveButton("Delete", (d, w) -> {
                store.remove(shift.optString("id"));
                refreshShifts();
                message("Deletion queued");
                syncNow();
            }).setNegativeButton("Cancel", null).show();
    }

    private void resolveConflict(JSONObject shift) {
        String id = shift.optString("id");
        new AlertDialog.Builder(this).setTitle("Sync conflict")
            .setMessage(shift.optString("_offlineStatus").replace("conflict:", "") +
                "\n\nKeep server version discards local edits. Retry mine checks the latest server revision and attempts to upload your changes.")
            .setPositiveButton("Retry mine", (d, w) -> work.execute(() -> {
                String feedback;
                try {
                    String version = new SyncClient(base(), store, prefs).currentVersion(id);
                    store.retry(id, version);
                    feedback = "Conflict queued again";
                } catch (Exception ex) { feedback = "Retry failed: " + ex.getMessage(); }
                String result = feedback;
                ui.post(() -> { message(result); refreshShifts(); syncNow(); });
            }))
            .setNeutralButton("Keep server", (d, w) -> {
                store.discard(id);
                refreshShifts();
                syncNow();
            })
            .setNegativeButton("Cancel", null).show();
    }

    private void toast(String value) { Toast.makeText(this, value, Toast.LENGTH_LONG).show(); }

    private void checkForUpdates(boolean manual) {
        long now = System.currentTimeMillis();
        long lastCheck = prefs.getLong("lastUpdateCheck", 0);
        if (!manual && now - lastCheck < 12L * 60 * 60 * 1000) return;
        work.execute(() -> {
            try {
                UpdateChecker.Update update = UpdateChecker.check(this);
                prefs.edit().putLong("lastUpdateCheck", System.currentTimeMillis()).apply();
                ui.post(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    if (update == null) {
                        if (manual) toast("BetterShift Android is up to date");
                        return;
                    }
                    if (!manual && prefs.getInt("dismissedUpdateCode", 0) == update.versionCode) return;
                    new AlertDialog.Builder(this)
                        .setTitle("Android update available")
                        .setMessage(update.releaseName + "\\n\\nA newer signed BetterShift APK is available on GitHub. " +
                            "Android will verify its signing certificate before installing. " +
                            "Older debug-signed installations may require uninstalling first; synchronize your offline edits before doing so.")
                        .setPositiveButton("Download update", (dialog, which) -> {
                            Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(update.downloadUrl));
                            try { startActivity(view); }
                            catch (Exception e) { toast("No browser available to open the update"); }
                        })
                        .setNegativeButton("Later", (dialog, which) ->
                            prefs.edit().putInt("dismissedUpdateCode", update.versionCode).apply())
                        .show();
                });
            } catch (Exception e) {
                if (manual) ui.post(() -> {
                    if (!isFinishing() && !isDestroyed()) toast("Update check failed: " + e.getMessage());
                });
            }
        });
    }

    @Override protected void onStart() {
        super.onStart();
        connectivity = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (connectivity != null && networkCallback == null) {
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(Network network) { ui.post(() -> {if(store.pendingCount()>0)syncNow();}); }
            };
            try { connectivity.registerDefaultNetworkCallback(networkCallback); }
            catch (RuntimeException ignored) { networkCallback = null; }
        }
        if (!base().isEmpty() && store.pendingCount()>0) syncNow();
        // Web mode displays its own update dialog; avoid a duplicate dialog
        // attached to this Activity while the original web UI is in front.
        if (base().isEmpty() || !prefs.getBoolean("webDefault", true)) checkForUpdates(false);
    }

    @Override protected void onStop() {
        if (connectivity != null && networkCallback != null) {
            try { connectivity.unregisterNetworkCallback(networkCallback); }
            catch (RuntimeException ignored) { }
            networkCallback = null;
        }
        super.onStop();
    }

    @Override protected void onDestroy() {
        work.shutdown();
        if(setupWeb!=null){setupWeb.destroy();setupWeb=null;setupReply=null;}
        store.close();
        super.onDestroy();
    }
}
