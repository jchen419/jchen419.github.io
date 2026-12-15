"use strict";
(function musicMain(){
  const button=document.getElementById("music-toggle");
  const audio=document.getElementById("background-music");
  const note=button.querySelector(".music-note"),pause=button.querySelector(".music-pause");
  const track=new URL("Shakuhachi_in_the_Moonlight.ogg?v=9debd73b56d0",document.baseURI).href;
  const cacheName="hanamikoji-music-v1",preferenceKey="hanamikoji.music.enabled";
  let enabled=true,ready=false,preparing=null,retryOnGesture=true,attempt=0;
  try{enabled=localStorage.getItem(preferenceKey)!=="off";}catch(_){/* Storage may be disabled. */}
  function remember(){try{localStorage.setItem(preferenceKey,enabled?"on":"off");}catch(_){}}
  function update(){
    const playing=!audio.paused&&!audio.ended;
    button.setAttribute("aria-pressed",String(playing));
    button.title=playing?"Pause music":"Play music";
    note.toggleAttribute("hidden",playing);pause.toggleAttribute("hidden",!playing);
  }
  // Cache the complete file, not individual media ranges; one blob URL serves
  // every play, pause and loop for this page, even across games.
  async function prepare(){
    let cache=null,cached=null,blob=null;
    try{if("caches" in window){cache=await caches.open(cacheName);cached=await cache.match(track);}}catch(_){/* HTTP cache is the fallback. */}
    if(cached&&cached.ok){
      try{const data=await cached.blob();if(data.size===1926371)blob=data;}catch(_){}
    }
    if(!blob){
      const response=await fetch(track,{cache:"default"});
      if(!response.ok)throw Error("Music request failed: "+response.status);
      blob=await response.blob();
      if(blob.size!==1926371)throw Error("Incomplete music file");
      if(cache){
        try{await cache.put(track,new Response(blob,{headers:{"Content-Type":"audio/ogg"}}));}catch(_){/* Private mode/quota restrictions must not prevent playback. */}
      }
    }
    audio.src=URL.createObjectURL(blob.type==="audio/ogg"?blob:new Blob([blob],{type:"audio/ogg"}));
  }
  function start(){
    if(!enabled||!audio.paused)return;
    if(!ready){
      if(!preparing){
        preparing=prepare().catch(()=>{
          // For file:// previews or environments where fetch is restricted.
          audio.src=track;
        }).then(()=>{ready=true;if(enabled)start();});
      }
      return;
    }
    const current=++attempt;
    retryOnGesture=false;
    function failed(error){
      if(current!==attempt)return;
      retryOnGesture=enabled&&error?.name==="NotAllowedError";
      update();
    }
    try{Promise.resolve(audio.play()).catch(failed);}catch(error){failed(error);}
    update();
  }
  function toggle(){
    if(!audio.paused&&!audio.ended){
      enabled=false;retryOnGesture=false;++attempt;audio.pause();remember();update();
    }else{
      enabled=true;remember();start();
    }
  }
  function onGesture(event){
    // The music button handles its own click, so a single press never plays
    // and immediately pauses the track. A manual pause is always respected.
    if(enabled&&retryOnGesture&&!button.contains(event.target))start();
  }
  button.addEventListener("click",toggle);
  document.addEventListener("click",onGesture);
  document.addEventListener("keydown",event=>{if(!event.repeat)onGesture(event);});
  audio.addEventListener("play",update);
  audio.addEventListener("playing",()=>{retryOnGesture=false;update();});
  audio.addEventListener("pause",update);
  audio.addEventListener("ended",update);
  audio.addEventListener("error",()=>{retryOnGesture=false;update();});
  update();
  if(enabled)start();
})();
