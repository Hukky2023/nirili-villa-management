package com.nirilivilla.management

import android.Manifest
import androidx.core.widget.doAfterTextChanged
import android.app.*
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.*
import android.text.*
import android.view.*
import android.webkit.*
import android.widget.*
import androidx.appcompat.app.AppCompatActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.*
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONObject
import java.util.concurrent.Executors

class MainActivity: AppCompatActivity() {
    private lateinit var api:StaffApi
    private lateinit var page:LinearLayout
    private val io=Executors.newSingleThreadExecutor()
    private var generation=0
    private var browser:WebView?=null
    private var signed=false
    private var screen=""
    private var notice=false
    private val navy=Color.rgb(12,44,63)
    private val teal=Color.rgb(0,109,108)
    private val muted=Color.rgb(72,98,113)
    private val paper=Color.rgb(239,246,248)
    private fun dp(n:Int)=(resources.displayMetrics.density*n).toInt()
    private fun bg(tint:Int)=GradientDrawable().apply{setColor(tint);cornerRadius=dp(15).toFloat()}
    private fun add(v:View,parent:LinearLayout=page,weight:Float=0f){
        parent.addView(v,LinearLayout.LayoutParams(if(weight>0)0 else -1,-2,weight).apply {setMargins(dp(3),dp(4),dp(3),dp(4))})
    }
    private fun line()=LinearLayout(this).also{add(it)}
    private fun label(s:String,size:Int=16,color:Int=navy,parent:LinearLayout=page,bold:Boolean=false)=TextView(this).apply{
        text=s;textSize=size.toFloat();setTextColor(color);setPadding(dp(4),dp(3),dp(4),dp(3))
        if(bold)setTypeface(typeface,1)
        add(this,parent)
    }
    private fun button(s:String,parent:LinearLayout=page,primary:Boolean=false,click:()->Unit)=Button(this).apply{
        text=s;isAllCaps=false;textSize=15f;minHeight=dp(49);minimumWidth=0
        setPadding(dp(8),dp(9),dp(8),dp(9));background=bg(if(primary)teal else Color.WHITE)
        setTextColor(if(primary)Color.WHITE else teal)
        setOnClickListener{click()};add(this,parent,if(parent===page)0f else 1f)
    }
    private fun field(title:String,secret:Boolean=false)=EditText(this).apply{
        hint=title;setSingleLine();textSize=16f;setTextColor(navy);setHintTextColor(muted);background=bg(Color.WHITE)
        setPadding(dp(17),dp(16),dp(17),dp(16))
        inputType=InputType.TYPE_CLASS_TEXT or if(secret)InputType.TYPE_TEXT_VARIATION_PASSWORD else InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        add(this)
    }
    private fun card(title:String,details:String,parent:LinearLayout=page,action:(()->Unit)?=null){
        val box=LinearLayout(this).apply{orientation=1;background=bg(Color.WHITE);setPadding(dp(12),dp(9),dp(12),dp(9))}
        add(box,parent)
        label(title,17,navy,box,true)
        if(details.isNotBlank())label(details,14,muted,box)
        if(action!=null)box.setOnClickListener{action()}
    }
    private fun start(title:String,sub:Boolean=false){
        mask=null;generation++;browser?.let{it.stopLoading();it.destroy()};browser=null
        screen=title
        page=LinearLayout(this).apply{orientation=1;setPadding(dp(13),dp(16),dp(13),dp(26))}
        val root=ScrollView(this).apply{setBackgroundColor(paper);addView(page)}
        setContentView(root)
        label("NIRILI    /    VILLA MANAGEMENT",12,teal,bold=true)
        if(sub)button("‹   Dashboard"){home()}
        label(title,28,bold=true)
    }
    private fun toast(s:String)=Toast.makeText(this,s,Toast.LENGTH_LONG).show()
    private fun error(e:Throwable)=if(e is ApiFailure)e.message.orEmpty() else "Connection interrupted. Refresh to check the latest status."
    private fun <T> task(work:()->T,failed:(Throwable)->Unit={toast(error(it))},done:(T)->Unit){
        val stamp=generation
        io.execute{
            val result=runCatching(work)
            runOnUiThread{if(!isDestroyed && stamp==generation)result.fold(done,failed)}
        }
    }
    override fun onCreate(state:Bundle?){
        super.onCreate(state)
        api=StaffApi(applicationContext)
        CookieManager.getInstance().setAcceptCookie(true)
        val content=findViewById<View>(android.R.id.content)
        ViewCompat.setOnApplyWindowInsetsListener(content){v,i->
            val b=i.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(b.left,b.top,b.right,b.bottom);i
        }
        onBackPressedDispatcher.addCallback(this,object:OnBackPressedCallback(true){
            override fun handleOnBackPressed(){
                val w=browser
                if(w!=null && w.canGoBack())w.goBack()
                else if(w!=null)resumeSession()
                else if(signed && screen!="Dashboard")home()
                else moveTaskToBack(true)
            }
        })
        notice=intent.getBooleanExtra("notice",false)
        resumeSession()
    }
    override fun onNewIntent(i:Intent){super.onNewIntent(i);if(i.getBooleanExtra("notice",false)){notice=true;resumeSession()}}
    override fun onResume(){
        super.onResume()
        if(signed && api.admin && screen=="Notifications")push()
    }
    override fun onDestroy(){generation++;browser?.destroy();io.shutdown();super.onDestroy()}
    private fun resumeSession(fresh:Boolean=false){
        signed=false
        if(api.route.isBlank()){login();return}
        start("Checking session…")
        task({api.call("auth/status").getBoolean("signedIn")},{label(error(it));button("Retry"){resumeSession()}}){
            if(!it){api.forget();login(if(fresh)"The server could not confirm your new session. Try web sign-in." else "Your session ended. Please sign in again.");return@task}
            signed=true
            if(api.admin)push()
            if(notice && api.admin){notice=false;open("Notifications")}else home()
        }
    }
    private var mask:CheckBox?=null
    override fun onPause(){
        mask?.isChecked=false
        super.onPause()
    }
    private fun login(message:String=""){
        signed=false;start("Admin & staff sign in")
        label("Dhiffushi  ·  Maldives",15,muted)
        val name=field("Username or email")
        name.setAutofillHints(View.AUTOFILL_HINT_USERNAME)
        val pass=field("Password",true)
        pass.setAutofillHints(View.AUTOFILL_HINT_PASSWORD)
        pass.isSaveEnabled=false
        pass.imeOptions=android.view.inputmethod.EditorInfo.IME_ACTION_DONE
        val show=CheckBox(this).apply{
            text="Show password";setTextColor(navy);textSize=16f;minHeight=dp(48)
            setOnCheckedChangeListener{_,visible->
                val cursor=pass.selectionEnd.coerceIn(0,pass.length())
                pass.transformationMethod=if(visible)null else android.text.method.PasswordTransformationMethod.getInstance()
                pass.setSelection(cursor)
            }
        }
        mask=show
        add(show)
        val feedback=label(message,15,Color.rgb(160,41,30))
        feedback.accessibilityLiveRegion=View.ACCESSIBILITY_LIVE_REGION_POLITE
        feedback.visibility=if(message.isEmpty())View.GONE else View.VISIBLE
        fun warn(msg:String){feedback.text=msg;feedback.visibility=View.VISIBLE}
        lateinit var submit:Button
        lateinit var web:Button
        submit=button("Sign in",primary=true){
            val user=name.text.toString().trim();val pw=pass.text.toString()
            show.isChecked=false
            if(user.isBlank()||pw.isEmpty()){warn("Enter your username and password.");return@button}
            feedback.visibility=View.GONE
            web.isEnabled=false;submit.isEnabled=false;submit.text="Signing in…"
            task({api.login(user,pw)},{
                web.isEnabled=true;submit.isEnabled=true;submit.text="Sign in"
                warn(when(it){
                    is ApiFailure->error(it)
                    is java.net.UnknownHostException->"Cannot reach Nirili. Check your internet connection."
                    is java.net.SocketTimeoutException->"Sign-in timed out. Please try again."
                    is javax.net.ssl.SSLException->"Secure connection failed. Check the date and time on your phone."
                    else->"Sign-in could not finish. Try web sign-in below."
                })
            }){pass.text.clear();resumeSession(true)}
        }
        pass.setOnEditorActionListener{_,action,_->if(action==android.view.inputmethod.EditorInfo.IME_ACTION_DONE && submit.isEnabled){submit.performClick();true}else false}
        web=button("Web sign-in"){show.isChecked=false;pass.text.clear();webLogin()}
        label("Use your Nirili account. Admin accounts open the admin dashboard automatically.",14,muted)
    }
    private fun webLogin(){
        start("Web sign-in")
        val layout=LinearLayout(this).apply{orientation=1}
        setContentView(layout)
        button("‹   Back to sign in",layout){login()}.layoutParams=LinearLayout.LayoutParams(-1,-2)
        val w=WebView(this);browser=w
        layout.addView(w,LinearLayout.LayoutParams(-1,0,1f))
        w.settings.javaScriptEnabled=true
        w.settings.domStorageEnabled=true
        w.webViewClient=object:WebViewClient(){
            var checking=false
            override fun shouldOverrideUrlLoading(v:WebView,r:WebResourceRequest)=!trusted(r.url)
            override fun onPageFinished(v:WebView,url:String){
                val u=Uri.parse(url)
                if(checking || !trusted(u) || u.path !in listOf("/","/restaurant","/restaurant/kitchen","/crew","/buggy-driver","/transport"))return
                if(u.path=="/" && u.getQueryParameter("portal") !in listOf("admin","staff"))return
                if(!u.getQueryParameter("tab").orEmpty().matches(Regex("[0-9a-f]{32}")))return
                checking=true
                task({api.acceptRoute(url.removePrefix(base))},{checking=false;toast(error(it))}){resumeSession(true)}
            }
        }
        w.loadUrl(base+"/login?portal=direct")
    }
    private fun push(){
        val mgr=getSystemService(NotificationManager::class.java)
        mgr.createNotificationChannel(NotificationChannel(getString(R.string.default_notification_channel_id),"Staff alerts",NotificationManager.IMPORTANCE_HIGH))
        val prefs=getSharedPreferences("staff3",0)
        if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
            if(!prefs.getBoolean("asked",false)){prefs.edit().putBoolean("asked",true).apply();requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS),1)}
            return
        }
        if(!mgr.areNotificationsEnabled())return
        val session=api.route
        FirebaseMessaging.getInstance().token.addOnSuccessListener(this){ token->
            if(signed && api.route==session)io.execute{
                if(api.route==session)runCatching{
                    api.call("admin-push",json("nativeToken" to token))
                    prefs.edit().putString("registered",token).apply()
                }.onFailure{runOnUiThread{if(!isDestroyed)toast("Push registration failed. Open Notifications to retry.")}}
            }
        }.addOnFailureListener(this){toast("Firebase is unavailable. Retry from Notifications.")}
    }
    override fun onRequestPermissionsResult(code:Int,p:Array<out String>,r:IntArray){
        super.onRequestPermissionsResult(code,p,r)
        if(code==1 && r.firstOrNull()==0 && signed && api.admin)push()
    }
    private fun confirm(message:String,yes:()->Unit){
        AlertDialog.Builder(this).setTitle("Confirm change").setMessage(message).setNegativeButton("Cancel",null).setPositiveButton("Confirm"){_,_->yes()}.show()
    }
    private fun logout():Unit=confirm("Sign out of this device?"){
        signed=false;start("Signing out…")
        task({
            val token=getSharedPreferences("staff3",0).getString("registered","").orEmpty()
            if(token.isNotBlank())runCatching{api.call("admin-push",json("nativeToken" to token),"DELETE")}
            api.call("auth/logout",JSONObject());api.forget()
        },{label(error(it));button("Retry sign out"){logout()};button("Return"){resumeSession()}}){login()}
    }
    private fun JSONObject.s(key:String)=if(isNull(key))"" else optString(key)
    private fun JSONObject.rows(key:String):List<JSONObject>{
        val a=optJSONArray(key)?:return emptyList()
        return (0 until a.length()).mapNotNull{a.optJSONObject(it)}
    }
    private fun JSONObject.summary(vararg keys:String)=keys.map{ s(it) }.filter{it.isNotBlank()}.joinToString("  ·  ")
    private fun money(cents:Long)="%.2f".format(java.util.Locale.US,cents/100.0)
    private fun home(){
        start("Dashboard")
        val bar=line()
        button("Refresh",bar){resumeSession()}
        button("Sign out",bar){logout()}
        val route=Uri.parse(api.route).path
        if(route!="/"){
            val name=when(route){"/crew"->"Crew";"/buggy-driver"->"Pickups";"/transport"->"Manifest";else->"Restaurant"}
            button(name,primary=true){open(name)}
            button("Open full workspace"){portal()}
            return
        }
        task({api.call("dashboard")},{e->
            if(e is ApiFailure && e.status==401){api.forget();login("The dashboard could not verify your session. Try web sign-in.");return@task}
            if(e !is ApiFailure || e.status!=403)label(error(e))
            modules(null)
        }){d->
            val stats=d.getJSONObject("stats");val rooms=d.getJSONObject("occupancy")
            label(d.s("date")+"    /    Dhiffushi",14,muted)
            card(rooms.s("occupied")+" of "+rooms.s("total")+" rooms occupied",rooms.s("available")+" available   ·   "+rooms.s("cleaning")+" cleaning   ·   "+rooms.s("maintenance")+" maintenance"){open("Rooms")}
            card(stats.s("checkIns")+" arrivals    /    "+stats.s("checkOuts")+" departures",stats.s("inHouseGuests")+" in house   ·   "+stats.s("pendingBookings")+" pending"){open("Bookings")}
            modules(d.optJSONObject("access"))
            if(d.rows("recent").isNotEmpty())label("Recent bookings",19,bold=true)
            d.rows("recent").forEach{card(it.s("guest"),it.summary("room","checkIn","checkOut","status"))}
        }
    }
    private fun modules(a:JSONObject?){
        val names=mutableListOf<String>()
        if(a!=null || api.admin)names.addAll(listOf("Bookings","Rooms","Guests","Buggy"))
        if(api.admin || a==null || a.optBoolean("excursions"))names.addAll(listOf("Excursions","Crew","Water sports","Partners"))
        if(api.admin || a?.optBoolean("transfers")==true)names.add("Transfers")
        if(api.admin || a?.optBoolean("pos")==true)names.add("Restaurant")
        if(api.admin || a?.optBoolean("revenue")==true)names.add("Receipts")
        if(api.admin)names.addAll(listOf("Agent bills","Guest report","Notifications","Connections","Users","Channels","Settings","Pickups","Manifest"))
        label("Staff tools",18,bold=true)
        names.chunked(2).forEach{pair->val row=line();pair.forEach{name->button(name,row){open(name)}}}
        button("Full management portal",primary=true){portal()}
    }
    private fun select(title:String,values:List<String>):Spinner{
        label(title,14,muted)
        return Spinner(this).apply{
            adapter=ArrayAdapter(this@MainActivity,android.R.layout.simple_spinner_dropdown_item,values)
            minimumHeight=dp(48)
            add(this)
        }
    }
    private fun today()=java.time.LocalDate.now(java.time.ZoneId.of("Indian/Maldives"))
    private fun date(title:String,initial:java.time.LocalDate):Button{
        label(title,14,muted)
        lateinit var b:Button
        b=button(initial.toString()){
            val current=java.time.LocalDate.parse(b.text.toString())
            DatePickerDialog(this,{_,y,m,d->b.text=java.time.LocalDate.of(y,m+1,d).toString()},current.year,current.monthValue-1,current.dayOfMonth).show()
        }
        return b
    }
    private fun booking(d:JSONObject,save:(JSONObject,String)->Unit){
        start("New direct booking",true)
        label("Adult guests only. For children or transfer packages, use the full workspace.",14,muted)
        val guest=field("Lead guest name")
        val arrival=date("Check-in",today());val departure=date("Check-out",today().plusDays(1))
        val rooms=d.rows("rooms").filter{it.s("status")!="Maintenance"}.map{it.s("number")}
        val room=select("Room · availability checked on save",listOf("Select room")+rooms)
        val count=select("Adults",listOf("1","2","3"))
        val meal=select("Meal plan",listOf("Bed & Breakfast","Half Board","Full Board"))
        val rate=field("Nightly room rate in USD")
        rate.inputType=InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
        val id=java.util.UUID.randomUUID().toString()
        button("Review booking",primary=true){
            val name=guest.text.toString().trim()
            val cents=parseCents(rate.text.toString())
            val nights=java.time.LocalDate.parse(departure.text.toString()).toEpochDay()-java.time.LocalDate.parse(arrival.text.toString()).toEpochDay()
            if(name.isBlank()||room.selectedItemPosition<1||nights !in 1L..365L||cents==null||cents>1000000){toast("Check the guest name, dates, room and nightly rate.");return@button}
            val pax=count.selectedItemPosition+1
            save(json("action" to "create","requestId" to id,"guest" to name,"room" to room.selectedItem.toString(),"checkIn" to arrival.text.toString(),"checkOut" to departure.text.toString(),"meal" to meal.selectedItem.toString(),"source" to "Direct","pax" to pax,"rateCents" to cents),
                name+" · Room "+room.selectedItem+" · "+pax+" adults\n"+arrival.text+" to "+departure.text+"\n"+meal.selectedItem+" · "+nights+" nights\nRoom total USD "+money(nights*cents))
        }
    }
    private fun payment(x:JSONObject,save:(JSONObject,String)->Unit){
        start("Room payment",true)
        val due=x.getJSONObject("folio").getLong("balanceCents")
        val title=x.summary("guest","room","checkIn","checkOut")
        card(title,"Outstanding USD "+money(due))
        val amount=field("Amount received in USD")
        amount.inputType=InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
        val method=select("Method",listOf("Cash","Card","Bank transfer"))
        val ref=field("Receipt reference (optional)")
        val requestId=java.util.UUID.randomUUID().toString()
        button("Review payment",primary=true){
            val cents=parseCents(amount.text.toString())
            if(cents==null || cents !in 1L..due){toast("Enter an amount within the outstanding balance.");return@button}
            save(json("action" to "payment","requestId" to requestId,"id" to x.s("id"),"method" to method.selectedItem.toString(),"cents" to cents,"reference" to ref.text.toString()),
                "Record USD "+money(cents)+" already received by "+method.selectedItem+" for "+title+"?\nRemaining USD "+money(due-cents))
        }
    }
    private fun order(d:JSONObject,save:(JSONObject,String)->Unit){
        start("New order",true)
        val table=select("Table",listOf("Select table")+(1..20).map{"Table "+it})
        val rooms=d.rows("rooms")
        val stay=select("Guest",listOf("Walk-in")+rooms.map{it.summary("room","guest","meal")})
        val customer=field("Walk-in name (optional)")
        val notes=field("Kitchen notes")
        val cart=mutableMapOf<JSONObject,Int>()
        val total=label("Loading menu…")
        val token=java.util.UUID.randomUUID().toString()
        task({api.call("menu")},{total.text=error(it)}){menu->
            val items=menu.rows("items").filter{it.has("cents") && it.has("id") && it.optBoolean("active",true)}
            val search=field("Find menu item")
            val list=LinearLayout(this).apply{orientation=1}
            fun update(){total.text=cart.values.sum().toString()+" items   ·   USD "+money(cart.entries.sumOf{it.key.optLong("cents")*it.value})+" before meal plan"}
            update()
            button("Review order",primary=true){
                if(table.selectedItemPosition<1||cart.isEmpty()){toast("Select a table and add an item.");return@button}
                val s=rooms.getOrNull(stay.selectedItemPosition-1)
                val lines=org.json.JSONArray()
                var cents=0L
                val review=cart.entries.joinToString("\n"){(x,q)->
                    val included=covered(s?.s("meal").orEmpty(),x.optBoolean("fullBoard"),s?.optBoolean("freeOrderAvailable")==true)
                    val cost=if(included)0L else q*x.getLong("cents")
                    cents+=cost
                    lines.put(json("id" to x.s("id"),"quantity" to q,"cents" to x.getLong("cents"),"included" to included))
                    q.toString()+" × "+x.s("name")+" · "+if(included)"Included" else money(cost)
                }
                save(json("action" to "create","items" to lines,"token" to token,"table" to table.selectedItem.toString(),"customer" to customer.text.toString(),"notes" to notes.text.toString(),"stayId" to s?.s("id").orEmpty()),
                    "Send to cashier?\n"+table.selectedItem+" · "+stay.selectedItem+"\n"+review+"\nTotal USD "+money(cents))
            }
            add(list)
            fun render(){
                list.removeAllViews()
                items.filter{it.summary("name","category").contains(search.text.toString(),true)}.forEach{x->
                    card(x.s("name")+"  × "+(cart[x]?:0),x.s("category")+"  ·  USD "+money(x.optLong("cents"))+"   /   Set quantity",list){
                        val qty=NumberPicker(this).apply{minValue=0;maxValue=100;value=cart[x]?:0;wrapSelectorWheel=false}
                        AlertDialog.Builder(this).setTitle(x.s("name")).setView(qty).setNegativeButton("Cancel",null).setPositiveButton("Set"){_,_->
                            qty.clearFocus()
                            if(qty.value==0)cart.remove(x) else cart[x]=qty.value
                            update();render()
                        }.show()
                    }
                }
            }
            search.doAfterTextChanged{render()};render()
        }
    }
    private fun open(name:String){
        start(name,true)
        val buttons=line()
        button("Refresh",buttons){open(name)}
        button("Full workspace",buttons){portal(name)}
        if(name=="Notifications"){
            button("Enable or retry alerts"){push();startActivity(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,packageName))}
        }
        val path=when(name){
            "Rooms","Guests","Bookings"->"stays"
            "Excursions"->"excursion-bookings"
            "Restaurant"->"pos"
            "Water sports"->"water-sports"
            "Partners"->"partners"
            "Buggy"->"buggy-management"
            "Crew"->"crew-trip-requests"
            "Pickups"->"buggy-driver"
            "Connections"->"transport/connections"
            "Users"->"staff-access"
            "Settings"->"property-catalog"
            "Channels"->"channels/booking-com"
            "Manifest"->"transport"
            "Agent bills"->"agent-bills"
            "Notifications"->"notifications"
            else->"dashboard"
        }
        val loading=label("Refreshing…",14,muted)
        task({api.call(path)},{e->loading.text=error(e);if(e is ApiFailure && e.status==401)resumeSession()}){d->
            loading.visibility=View.GONE
            val rev=d.optLong("revision",-1)
            fun change(body:JSONObject,question:String)=confirm(question){
                start("Saving…")
                task({api.call(path,body.put("revision",rev),if(name=="Pickups" || name=="Excursions")"PATCH" else "POST")},{toast(error(it));open(name)}){toast("Saved");open(name)}
            }
            if(name=="Bookings")button("New direct booking",primary=true){booking(d,::change)}
            if(name=="Restaurant" && !d.optBoolean("kitchenOnly"))button("New order",primary=true){order(d,::change)}
            val entries=mutableListOf<Triple<String,String,(() -> Unit)?>>()
            fun row(t:String,detail:String,action:(()->Unit)?=null){entries.add(Triple(t.ifBlank{"Details"},detail,action))}
            when(name){
                "Rooms"->d.rows("rooms").forEach{x->
                    val no=x.s("number")
                    row("Room "+no+"    "+x.s("status"),x.summary("type","note")+"\nManage room ›"){
                        val opts=arrayOf("Available","Cleaning","Maintenance","Edit note")
                        AlertDialog.Builder(this).setTitle("Room "+no).setItems(opts){_,i->
                            if(i<3)change(json("action" to "roomstatus","room" to no,"status" to opts[i]),"Set room "+no+" to "+opts[i]+"?")
                            else{
                                val note=EditText(this).apply{setText(x.s("note"))}
                                AlertDialog.Builder(this).setTitle("Housekeeping note").setView(note).setNegativeButton("Cancel",null).setPositiveButton("Review"){_,_->change(json("action" to "note","room" to no,"note" to note.text.toString()),"Save note for room "+no+"?")}.show()
                            }
                        }.show()
                    }
                }
                "Bookings","Guests"->{
                    if(name=="Bookings")d.rows("requests").filter{it.s("status").contains("pending",true)}.forEach{row("Request  ·  "+it.summary("guest","name"),it.summary("checkIn","checkOut","status"))}
                    d.rows("stays").sortedByDescending{it.s("checkIn")}.forEach{x->
                        val info=x.summary("checkIn","checkOut","status","meal")
                        val title="Room "+x.s("room")+"  ·  "+x.s("guest")
                        if(name=="Guests")row(title,info+"\n"+x.summary("whatsapp","email")+"\n"+x.rows("guests").joinToString(", "){it.s("name")})
                        else if((x.optJSONObject("folio")?.optLong("balanceCents")?:0L)>0L && x.s("status")!="Cancelled")row(title,info+"\nUSD "+money(x.getJSONObject("folio").optLong("balanceCents"))+" due · Record payment ›"){payment(x,::change)}
                        else if(x.s("status")=="In House")row(title,info+"\nCheck out ›"){change(json("action" to "checkout","id" to x.s("id")),"Check out "+title+"? This ends guest access and marks the room for cleaning.")}
                        else row(title,info)
                    }
                }
                "Excursions","Water sports"->d.rows("bookings").sortedByDescending{it.s("date")}.forEach{x->
                    val title=x.summary("excursion","name","activity","guest","guestName")
                    val details=x.summary("date","time","room","hotel","status","tripStatus")+"\n"+x.summary("quantity","guests","vessel","phone","paymentStatus")
                    if(name=="Excursions" && d.optBoolean("canReassign") && x.s("guestType")=="Walk-in" && !x.optBoolean("guestNotified")){
                        row(title,details+"\nRecord WhatsApp notification ›"){
                            change(json("action" to "mark-whatsapp-notified","id" to x.s("id"),"packageGroupId" to x.s("packageGroupId"),"notified" to true),"Confirm you already informed "+x.s("guest")+" on WhatsApp about this booking and linked package trips. This does not send a message.")
                        }
                    }else row(title,details+if(x.optBoolean("guestNotified"))"\nGuest informed" else "")
                }
                "Restaurant"->listOf("orders","guestOrders").forEach{kind->d.rows(kind).forEach{x->
                    val title=x.summary("customer","guest","table","room","kitchen")
                    val items=x.summary("quantity","name")+x.rows("items").joinToString("\n"){it.summary("qty","quantity","name","title")}+"\n"+x.summary("notes","paymentStatus")
                    val next=nextStage(x.s("kitchen"))
                    if(x.s("kitchen")=="Awaiting cashier" && d.optBoolean("canPay"))row(title,items+"\nSend to kitchen ›"){change(json("action" to (if(kind=="orders")"sendkitchen" else "sendguestkitchen"),"id" to x.s("id")),"Send "+title+" to the kitchen?")} else if(next==null)row(title,items) else row(title,items+"\nMark "+next+" ›"){
                        change(json("action" to (if(kind=="orders")"kitchen" else "guestkitchen"),"id" to x.s("id"),"status" to next),"Move "+title+" to "+next+"?")
                    }
                }}
                "Crew"->(d.rows("trips")+d.rows("requests")).forEach{x->row(x.summary("name","crewName","vessel","type"),x.summary("date","time","status","pax","reason"))}
                "Pickups","Buggy"->(d.rows("pickups")+d.rows("dispatches")).forEach{x->
                    val title=x.summary("pickupTime","time","guest","name")
                    val detail=x.summary("location","destination","room","status","phone","notes")
                    val action=nextPickup(x.s("status"))
                    if(name=="Pickups" && action!=null)row(title,detail+"\n"+action.replace('-',' ')+" ›"){
                        change(json("id" to x.s("id"),"action" to action),"Update "+title+" to "+action.replace('-',' ')+"? This may notify the guest.")
                    }else row(title,detail)
                }
                "Users"->d.rows("users").filter{it.s("role")!="guest"}.forEach{x->row(x.summary("name","role"),x.summary("username","email")+"\n"+if(x.s("active") in listOf("true","1"))"Active" else "Inactive")}
                "Settings"->listOf("packages","services","promotions","ratePeriods").forEach{k->d.rows(k).forEach{x->row(x.summary("name","title","label").ifBlank{k},x.summary("description","validFrom","validTo","status"))}}
                "Channels"->{
                    d.optJSONObject("connection")?.let{row("Booking.com",it.summary("mode","status"))}
                    d.rows("recentReservations").forEach{x->row(x.summary("guest_name","booking_reference"),x.summary("check_in","check_out","status"))}
                    d.rows("recentEvents").forEach{x->row(x.summary("event_type","status"),x.summary("direction","created_at"))}
                }
                "Manifest"->d.rows("bookings").forEach{x->x.rows("journeys").forEach{j->
                    row(j.summary("date","depart","from","to"),x.summary("name","phone","status")+"\n"+j.s("boat")+"  ·  Seats "+j.s("seats"))
                }}
                "Connections"->d.rows("apps").forEach{x->row(x.s("name"),x.s("role"))}
                "Transfers"->d.rows("transfers").forEach{x->row(x.summary("time","name"),x.s("pax")+" guests  ·  "+x.summary("vessel","status"))}
                "Partners"->d.rows("partners").forEach{x->row(x.s("name"),x.summary("phone","email","pickup"))}
                "Agent bills"->{
                    val agents=d.rows("agents").associate{it.s("id") to it.s("name")}
                    d.rows("bills").forEach{x->row(agents[x.s("agentId")].orEmpty()+"  ·  "+x.s("guest"),x.summary("checkIn","status")+"\nUSD "+money(x.optLong("balanceCents"))+" due of "+money(x.optLong("totalCents")))}
                }
                "Guest report"->d.rows("guestStays").forEach{x->row(x.summary("roomNumber","guestName"),x.summary("country","roomType","checkIn","checkOut","status"))}
                "Receipts"->d.optJSONObject("revenue")?.rows("days")?.reversed()?.forEach{x->row(x.s("date"),"USD "+money(x.optLong("usdCents"))+"    /    MVR "+money(x.optLong("mvrCents")))}
                "Notifications"->{
                    button("Mark all as read"){confirm("Mark all notifications as read?"){
                        task({api.call(path,JSONObject(),"PATCH")}){open(name)}
                    }}
                    d.rows("notifications").forEach{x->row(x.s("title"),x.summary("detail","createdAt"))}
                }
            }
            val search=field("Search "+name.lowercase())
            val results=LinearLayout(this).apply{orientation=1};add(results)
            fun render(){
                val hits=entries.filter{(it.first+" "+it.second).contains(search.text.toString().trim(),true)}
                results.removeAllViews()
                label(if(hits.isEmpty())"No records found" else hits.size.toString()+" records",14,muted,results)
                var index=0
                fun more(){
                    hits.drop(index).take(40).forEach{card(it.first,it.second,results,it.third)}
                    index+=40
                    if(index<hits.size){
                        val next=Button(this).apply{text="Show more";setOnClickListener{results.removeView(this);more()}}
                        add(next,results)
                    }
                }
                more()
            }
            search.doAfterTextChanged{render()}
            render()
        }
    }
    @android.annotation.SuppressLint("SetJavaScriptEnabled")
    private fun portal(name:String=""){
        start("Workspace")
        val layout=LinearLayout(this).apply{orientation=1}
        setContentView(layout)
        button("‹   Return to app",layout){resumeSession()}.layoutParams=LinearLayout.LayoutParams(-1,-2)
        val w=WebView(this);browser=w
        layout.addView(w,LinearLayout.LayoutParams(-1,0,1f))
        w.settings.javaScriptEnabled=true
        w.settings.domStorageEnabled=true
        w.webChromeClient=WebChromeClient()
        w.webViewClient=object:WebViewClient(){
            var first=true
            override fun shouldOverrideUrlLoading(view:WebView,request:WebResourceRequest):Boolean{
                if(trusted(request.url))return false
                if(request.isForMainFrame && request.hasGesture() && request.url.scheme in listOf("https","tel","mailto")){
                    runCatching{startActivity(Intent(Intent.ACTION_VIEW,request.url))}
                }
                return true
            }
            override fun onPageFinished(view:WebView,url:String){
                if(!trusted(Uri.parse(url)))return
                CookieManager.getInstance().flush()
                if(!first)return
                first=false
                val target=when(name){
                    "Excursions","Restaurant","Transfers","Water sports"->"Nirili "+name.replace("sports","Sports")
                    "Buggy"->"Nirili Ride"
                    "Agent bills"->"Bills"
                    "Guest report"->"Guest Details Report"
                    "Receipts"->"Reports"
                    "Connections"->"Connected Apps"
                    else->name
                }
                if(target.isNotEmpty())view.evaluateJavascript("""
                  (function(){let n=0;const t=setInterval(()=>{
                    const b=Array.from(document.querySelectorAll('.admin aside nav button')).find(x=>x.innerText.trim()===${JSONObject.quote(target)});
                    if(b){clearInterval(t);b.click()}else if(++n>15)clearInterval(t)
                  },250)})();
                """.trimIndent(),null)
            }
        }
        w.loadUrl(base+api.route)
    }
}
