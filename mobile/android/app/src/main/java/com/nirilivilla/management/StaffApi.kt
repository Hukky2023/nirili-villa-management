package com.nirilivilla.management

import android.content.Context
import android.net.Uri
import android.webkit.CookieManager
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

class ApiFailure(val status:Int, message:String):Exception(message)
val base = BuildConfig.MANAGEMENT_URL.trimEnd('/')
fun trusted(u:Uri) = u.scheme=="https" && u.encodedAuthority==Uri.parse(base).encodedAuthority
fun json(vararg pairs:Pair<String,Any>) = JSONObject().also { obj -> pairs.forEach { obj.put(it.first,it.second) } }

class StaffApi(context:Context) {
    private val prefs=context.getSharedPreferences("staff3",0)
    val route get()=prefs.getString("route","").orEmpty()
    val tab get()=Uri.parse(route).getQueryParameter("tab").orEmpty()
    val admin get()=Uri.parse(route).getQueryParameter("portal")=="admin"
    private val jar=CookieManager.getInstance()
    fun forget(){
        prefs.edit().clear().commit()
        jar.removeAllCookies(null)
        jar.flush()
    }
    fun login(name:String,password:String){
        val r=call("auth/login",json("username" to name,"password" to password,"portal" to "direct"))
        val target=r.getString("redirect")
        val u=Uri.parse(base+target)
        require(trusted(u) && u.path in listOf("/","/restaurant","/restaurant/kitchen","/crew","/buggy-driver","/transport"))
        require(Regex("[0-9a-f]{32}").matches(u.getQueryParameter("tab").orEmpty()))
        jar.flush()
        prefs.edit().putString("route",target).commit()
    }
    fun call(path:String,body:JSONObject?=null,method:String=if(body==null)"GET" else "POST"):JSONObject {
        val c=URL(base+"/api/"+path+if(tab.isEmpty())"" else (if('?' in path)"&" else "?")+"tab="+tab).openConnection() as HttpURLConnection
        try {
            c.instanceFollowRedirects=false
            c.useCaches=false
            c.connectTimeout=12000
            c.readTimeout=30000
            c.requestMethod=method
            c.setRequestProperty("Origin",base)
            c.setRequestProperty("Accept","application/json")
            if(tab.isNotEmpty()){
                c.setRequestProperty("X-Nirili-Tab",tab)
                jar.getCookie(base+"/")?.let { c.setRequestProperty("Cookie",it) }
            }
            if(body!=null){
                c.doOutput=true
                c.setRequestProperty("Content-Type","application/json")
                val bytes=body.toString().toByteArray()
                c.setFixedLengthStreamingMode(bytes.size)
                c.outputStream.use { it.write(bytes) }
            }
            val code=c.responseCode
            c.headerFields.filterKeys { it.equals("Set-Cookie",true) }.values.flatten().forEach { jar.setCookie(base+"/",it) }
            if(code==303 && path=="auth/logout")return JSONObject()
            val raw=(if(code in 200..299)c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
            val obj=runCatching { JSONObject(raw) }.getOrNull()
            if(code !in 200..299 || obj==null)throw ApiFailure(code,obj?.optString("error")?.takeIf { it.isNotBlank() }?.take(220) ?: "Could not load this service. Please retry.")
            return obj
        } finally { c.disconnect() }
    }
}
