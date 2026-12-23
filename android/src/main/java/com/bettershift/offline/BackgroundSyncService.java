package com.bettershift.offline;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Network-constrained periodic sync even when the app UI is not open. */
public final class BackgroundSyncService extends JobService {
    private static final int JOB_ID = 641901;
    private ExecutorService executor;

    public static void schedule(Context context) {
        JobScheduler jobs = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (jobs == null) return;
        JobInfo info = new JobInfo.Builder(JOB_ID,
            new ComponentName(context, BackgroundSyncService.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPeriodic(15 * 60 * 1000L)
            .setPersisted(true)
            .build();
        jobs.schedule(info);
    }

    @Override public boolean onStartJob(JobParameters params) {
        executor = Executors.newSingleThreadExecutor();
        executor.execute(() -> {
            try (OfflineStore store = new OfflineStore(this)) {
                SharedPreferences prefs = getSharedPreferences("bettershift-mobile", MODE_PRIVATE);
                String base = prefs.getString("base", "");
                if (base != null && !base.isEmpty() && store.pendingCount() > 0) {
                    new SyncClient(base, store, prefs).sync();
                }
            } catch (Exception ex) {
                Log.w("BetterShiftSync", "Deferred sync: " + ex.getClass().getSimpleName());
            } finally {
                jobFinished(params, false);
            }
        });
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        if (executor != null) executor.shutdownNow();
        return true;
    }
}
