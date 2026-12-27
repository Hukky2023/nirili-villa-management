package com.nirilivilla.management

import android.app.*
import android.content.Intent
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class NiriliFirebaseMessagingService:FirebaseMessagingService(){
    override fun onNewToken(token:String){
        val api=StaffApi(this)
        if(api.admin)runCatching{
            api.call("admin-push",json("nativeToken" to token))
            getSharedPreferences("staff3",0).edit().putString("registered",token).apply()
        }
    }
    override fun onMessageReceived(message:RemoteMessage){
        val api=StaffApi(this)
        if(!api.admin)return
        val manager=getSystemService(NotificationManager::class.java)
        if(!manager.areNotificationsEnabled())return
        val channel=getString(R.string.default_notification_channel_id)
        manager.createNotificationChannel(NotificationChannel(channel,"Staff alerts",NotificationManager.IMPORTANCE_HIGH))
        val intent=Intent(this,MainActivity::class.java).putExtra("notice",true)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val tap=PendingIntent.getActivity(this,1,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification=NotificationCompat.Builder(this,channel).setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Nirili Villa").setContentText("New staff update. Tap to view.")
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(tap).setAutoCancel(true).build()
        manager.notify((message.data["tag"]?:message.messageId?:System.currentTimeMillis().toString()).hashCode(),notification)
    }
}