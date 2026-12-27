package com.nirilivilla.management

import android.content.Context
import android.net.Uri
import android.webkit.CookieManager
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit
import org.json.JSONObject

class ApiFailure(val status:Int, message:String):Exception(message)
val base = BuildConfig.MANAGEMENT_URL.trimEnd('/')
fun trusted(u:Uri) = u.scheme=="https" && u.encodedAuthority==Uri.parse(base).encodedAuthority
fun json(vararg pairs:Pair<String,Any>) = JSONObject().also { obj -> pairs.forEach { obj.put(it.first,it.second) } }

class StaffApi(context:Context) {
    private val prefs=context.getSharedPreferences("staff3",0)
    val route get()=prefs.getString("route","").orEmpty()
    val tab get()=if(route.isEmpty()) "" else Uri.parse(route).getQueryParameter("tab").orEmpty()
    val admin get()=route.isNotEmpty() && Uri.parse(route).getQueryParameter("portal")=="admin"
    private val jar=CookieManager.getInstance()
    fun forget(){
        val oldTab=tab
        prefs.edit().clear().commit()
        if(oldTab.isNotEmpty())jar.setCookie(base+"/","nirili_session_"+oldTab+"=; Path=/; Max-Age=0; Secure; HttpOnly")
        jar.flush()
    }
    fun login(name:String,password:String){
        val r=call("auth/login",json("username" to name,"password" to password,"portal" to "direct"))
        acceptRoute(r.optString("redirect"))
    }
    fun acceptRoute(target:String){
        val u=Uri.parse(base+target)
        require(target.startsWith("/") && trusted(u) && u.path in listOf("/","/restaurant","/restaurant/kitchen","/crew","/buggy-driver","/transport"))
        require(Regex("[0-9a-f]{32}").matches(u.getQueryParameter("tab").orEmpty()))
        jar.flush()
        if(sessionCookie(u.getQueryParameter("tab").orEmpty())==null)
            throw ApiFailure(0,"Your sign-in was accepted but the session cookie was missing. Try web sign-in.")
        prefs.edit().putString("route",target).commit()
    }
    fun call(path:String,body:JSONObject?=null,method:String=if(body==null)"GET" else "POST"):JSONObject {
        val id=tab
        val url=base+"/api/"+path+if(id.isEmpty())"" else (if('?' in path)"&" else "?")+"tab="+id
        val req=Request.Builder().url(url).header("Origin",base).header("Accept","application/json")
            .header("Referer",base+"/"+if(id.isEmpty())"" else "?tab="+id)
            .header("Cache-Control","no-cache")
        if(id.isNotEmpty()){
            req.header("X-Nirili-Tab",id)
            sessionCookie(id)?.let{req.header("Cookie",it)}
        }
        req.method(method,body?.toString()?.toRequestBody("application/json; charset=utf-8".toMediaType()))
        client.newCall(req.build()).execute().use { response->
            val code=response.code
            if(code==303 && path=="auth/logout")return JSONObject()
            val obj=runCatching{JSONObject(response.body?.string().orEmpty())}.getOrNull()
            if(!response.isSuccessful || obj==null){
                val message=obj?.optString("error")?.takeIf{it.isNotBlank()}?.take(220) ?: when(code){
                    401->"Check your username and password."
                    403->"Access was refused. Try web sign-in."
                    429->"Too many sign-in attempts. Please wait before trying again."
                    else->"The service returned HTTP "+code+". Please retry."
                }
                throw ApiFailure(code,message)
            }
            if(path=="auth/login"){
                val next=Uri.parse(obj.optString("redirect")).getQueryParameter("tab").orEmpty()
                if(!Regex("[a-f0-9]{32}").matches(next))throw ApiFailure(0,"The server did not return a valid session. Try web sign-in.")
                response.headers("Set-Cookie").filter{it.startsWith("nirili_session_"+next+"=")}.forEach{
                    jar.setCookie(base+"/",it)
                }
            }
            return obj
        }
    }
    private fun sessionCookie(id:String)=jar.getCookie(base+"/")?.split(';')?.map{it.trim()}?.firstOrNull{
        it.startsWith("nirili_session_"+id+"=") && it.substringAfter('=').isNotEmpty()
    }
    private val client=OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .connectTimeout(15,TimeUnit.SECONDS).readTimeout(40,TimeUnit.SECONDS).build()
}
