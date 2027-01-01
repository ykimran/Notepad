package com.memento.notes;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/** Keeps the process eligible to finish a user-started transfer while its UI is hidden.
 * No notebook contents, account details, or credentials are stored in the notification. */
public final class TransferService extends Service {
    static final String CHANNEL="notepad-transfers";
    static final int NOTIFICATION=306;
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        NotificationManager notifications=getSystemService(NotificationManager.class);
        if(notifications!=null)notifications.createNotificationChannel(
            new NotificationChannel(CHANNEL,"Notepad transfers",NotificationManager.IMPORTANCE_LOW));
        Intent launch=getPackageManager().getLaunchIntentForPackage(getPackageName());
        Notification.Builder builder=new Notification.Builder(this,CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("Notepad").setContentText("Finishing an active transfer")
            .setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_PROGRESS);
        if(launch!=null)builder.setContentIntent(PendingIntent.getActivity(this,0,launch,
            PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE));
        if(Build.VERSION.SDK_INT>=29)startForeground(NOTIFICATION,builder.build(),ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(NOTIFICATION,builder.build());
        return START_NOT_STICKY;
    }
    @Override public void onTimeout(int startId,int fgsType){stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();}
    @Override public void onDestroy(){stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();}
}
