package com.nirilivilla.management
fun nextStage(stage:String):String?=when(stage){
    "Sent"->"Preparing"
    "Preparing"->"Ready"
    "Ready"->"Served"
    else->null
}
fun nextPickup(status:String):String?=when(status){
    "Assigned"->"on-the-way"
    "Driver on the way","Pending pickup"->"arrived"
    "Arrived"->"boarded"
    "On trip"->"complete"
    else->null
}
fun parseCents(text:String):Long?{
    if(!Regex("[0-9]{1,8}([.][0-9]{1,2})?").matches(text))return null
    return text.toBigDecimal().movePointRight(2).longValueExact()
}
fun covered(meal:String,eligible:Boolean,remaining:Boolean)=eligible && remaining && meal in listOf("Half Board","Full Board")
