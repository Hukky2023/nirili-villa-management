package com.nirilivilla.management
fun nextStage(stage:String):String?=when(stage){
    "Sent"->"Preparing"
    "Preparing"->"Ready"
    "Ready"->"Served"
    else->null
}