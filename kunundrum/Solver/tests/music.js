'use strict';
// Run from Solver/: node tests/music.js. No browser or music files needed.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../../music.js'), 'utf8');

async function tests(run, assert) {
  const flush = async () => { for (let i=0;i<30;i++) await Promise.resolve(); };
  function setup({protocol='https:',blocked=false,manual=false,fail=[]}={}) {
    class Element {
      constructor() { this.listeners = new Map(); this.attrs = {}; }
      addEventListener(name,fn) { if(!this.listeners.has(name))this.listeners.set(name,new Set());this.listeners.get(name).add(fn); }
      removeEventListener(name,fn) { this.listeners.get(name)?.delete(fn); }
      emit(name,event={}) { for(const fn of [...(this.listeners.get(name)||[])])fn(event); }
      setAttribute(name,value) { this.attrs[name]=value; }
      contains(target) { return target===this; }
      click() { this.emit('click'); }
    }
    const audio = new Element(), button = new Element(), icon = new Element(), doc = new Element();
    const requests=[],pending=[],urls=[],played=[],assigned=[];
    let deny=blocked, current='';
    audio.paused=true;
    Object.defineProperty(audio,'src',{get:()=>current,set:value=>{current=value;assigned.push(value);audio.paused=true;audio.error=null;}});
    audio.play=async()=>{
      played.push(audio.src);
      if(deny){deny=false;const error=new Error('blocked');error.name='NotAllowedError';throw error;}
      audio.paused=false;audio.emit('play');
    };
    audio.pause=()=>{audio.paused=true;audio.emit('pause');};
    doc.getElementById=id=>({'music-audio':audio,'music-toggle':button,'music-icon':icon}[id]);
    doc.querySelector=()=>null;
    const complete=(entry,ok=true)=>entry.resolve({status:ok?200:503,ok,blob:async()=>({size:123,path:entry.url})});
    const ctx={document:doc,location:{protocol},
      URL:{createObjectURL:blob=>{const url='blob:test/'+blob.path;urls.push(url);return url;}},
      fetch:url=>{
        requests.push(url);
        return new Promise(resolve=>{
          const entry={url,resolve};pending.push(entry);
          if(!manual)complete(entry,!fail.includes(requests.length));
        });
      }};
    run(ctx);
    return {audio,button,doc,requests,pending,urls,played,assigned,complete,
      gesture:()=>doc.emit('pointerdown',{type:'pointerdown',target:{}}),
      end:()=>{audio.paused=true;audio.emit('ended');}};
  }
  const normal=setup();await flush();
  assert.equal(normal.requests.length,2,'current plus next only');
  assert.equal(normal.audio.paused,false);
  for(let i=0;i<11;i++){normal.end();await flush();}
  assert.equal(normal.requests.length,5,'playlist wrap never fetches again');
  assert.equal(normal.urls.length,5,'one object URL per track');
  assert.equal(normal.played.length,12);
  assert.equal(normal.played[0],normal.played[5]);
  assert.equal(normal.played[1],normal.played[6]);
  normal.button.click();const before=normal.assigned.length;
  normal.button.click();await flush();
  assert.equal(normal.assigned.length,before,'resume must not change source');
  assert.equal(normal.requests.length,5);
  const blocked=setup({blocked:true});await flush();
  assert.equal(blocked.requests.length,1,'do not preload if autoplay denied');
  assert.equal(blocked.button.attrs['aria-pressed'],'false');
  blocked.gesture();await flush();
  assert.equal(blocked.audio.paused,false);
  assert.equal(blocked.requests.length,2);
  const loading=setup({manual:true});
  assert.equal(loading.requests.length,1);
  loading.gesture();await flush();assert.equal(loading.requests.length,1,'gesture shares pending download');
  loading.button.click();loading.complete(loading.pending[0]);await flush();
  assert.equal(loading.played.length,0,'pause prevents late playback');
  loading.button.click();await flush();
  assert.equal(loading.requests.length,2,'reuse first URL; preload second');
  loading.end();await flush();
  assert.equal(loading.requests.length,2,'transition shares unfinished preload');
  loading.complete(loading.pending[1]);await flush();
  assert.equal(loading.played.length,2);
  assert.equal(loading.requests.length,3);
  const retry=setup({fail:[2]});await flush();
  retry.end();await flush();
  assert.equal(retry.requests[1],retry.requests[2],'failed preload retries at transition');
  assert.equal(retry.audio.paused,false);
  const missing=setup({fail:[1]});await flush();
  assert.match(missing.button.title,/Music unavailable/);
  missing.button.click();await flush();
  assert.equal(missing.requests[0],missing.requests[1]);
  assert.equal(missing.audio.paused,false);
  const file=setup({protocol:'file:'});await flush();
  assert.equal(file.requests.length,0);
  assert.equal(file.urls.length,0);
  assert.equal(file.played[0],'./Music/ame_en_peine.mp3');
  file.end();await flush();
  assert.equal(file.played[1],'./Music/first_ray.mp3');
  assert.equal(file.requests.length,0);
}
tests(ctx=>vm.runInNewContext(source,ctx),assert).then(()=>console.log('music-test: playlist cache, preloading, autoplay, pending pause, retries and file:// passed')).catch(e=>{console.error(e);process.exitCode=1;});
