"use strict";
importScripts("/vendor/js-interpreter.min.js");
onmessage=function(e){
 let output="",steps=0;
 try{
 const machine=new JSInterpreter(e.data,function(vm,global){
 vm.setProperty(global,"print",vm.createNativeFunction(function(x){if(output.length<8000)output+=String(x).slice(0,1000)+"\n"}));
 });
 while(machine.step())if(++steps>100000)throw Error("Step limit reached.");
 postMessage(output||"Completed. Use print(value) to see a result.");
 }catch(err){postMessage(output+err.message)}
};
