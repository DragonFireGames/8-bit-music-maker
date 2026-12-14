import { ScratchRuntime } from "./scratch-runtime.js";

const STAGE_WIDTH=960;
const STAGE_HEIGHT=720;
const canvas=document.querySelector("#music-maker");
const context=canvas.getContext("2d",{alpha:false});
let runtime=null;

function loadImage(path) {
  return new Promise((resolve,reject)=>{
    const image=new Image();
    image.onload=()=>resolve(image);
    image.onerror=()=>reject(new Error("Could not load original Scratch artwork: "+path));
    image.src=path;
  });
}

async function loadProject() {
  const response=await fetch("./assets/scratch-project/project.json");
  if(!response.ok)throw new Error("Could not load the recovered Scratch project ("+response.status+").");
  return response.json();
}

async function loadProjectImages(project) {
  const costumeFiles=new Set();
  for(const target of project.targets) {
    for(const costume of target.costumes||[]) {
      if(costume.md5ext)costumeFiles.add(costume.md5ext);
    }
  }
  const images=new Map();
  const loadQueue=[...costumeFiles];
  const concurrency=8;
  let nextIndex=0;
  async function loadNext() {
    while(nextIndex<loadQueue.length) {
      const file=loadQueue[nextIndex++];
      images.set(file,await loadImage("./media/"+file));
    }
  }
  await Promise.all(Array.from({length:Math.min(concurrency,loadQueue.length)},()=>loadNext()));
  return images;
}

function initializeInput(runtimeInstance) {
  canvas.addEventListener("pointerdown",event=>{
    event.preventDefault();
    runtimeInstance.handlePointerDown(event);
    try{canvas.setPointerCapture(event.pointerId);}
    catch(error){if(error.name!=="NotFoundError")throw error;}
  });
  window.addEventListener("pointermove",event=>{
    runtimeInstance.handlePointerMove(event);
  });
  window.addEventListener("pointerup",event=>{
    runtimeInstance.handlePointerUp(event);
  });
  window.addEventListener("pointercancel",event=>{
    runtimeInstance.handlePointerUp(event);
  });
  window.addEventListener("keydown",event=>{
    runtimeInstance.handleKeyDown(event);
  });
  window.addEventListener("keyup",event=>{
    runtimeInstance.handleKeyUp(event);
  });
  window.addEventListener("blur",()=>{
    runtimeInstance.handleWindowBlur();
  });
  canvas.addEventListener("contextmenu",event=>event.preventDefault());
}

function renderFatalError(error) {
  console.error(error);
  context.save();
  context.setTransform(1,0,0,1,0,0);
  context.fillStyle="#000000";
  context.fillRect(0,0,STAGE_WIDTH,STAGE_HEIGHT);
  context.fillStyle="#ffffff";
  context.font="bold 24px monospace";
  context.fillText("Could not start 8-Bit Music Maker.",32,64);
  context.font="16px monospace";
  const message=String(error?.message||error);
  const words=message.split(" ");
  let line="",y=96;
  for(const word of words) {
    const candidate=line?line+" "+word:word;
    if(context.measureText(candidate).width>880&&line) {
      context.fillText(line,32,y);
      line=word;
      y+=24;
    } else line=candidate;
  }
  if(line)context.fillText(line,32,y);
  context.restore();
}

async function start() {
  try {
    const project=await loadProject();
    const images=await loadProjectImages(project);
    runtime=new ScratchRuntime(project,images,canvas,context);
    initializeInput(runtime);
    runtime.render();
    const audioPreload=await runtime.preloadSounds();
    if(audioPreload.failed>0)console.error("Some original Scratch sounds could not be preloaded.",audioPreload);
    runtime.start();
  } catch(error) {
    renderFatalError(error);
  }
}

start();
