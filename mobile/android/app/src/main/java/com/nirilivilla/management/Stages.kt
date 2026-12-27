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