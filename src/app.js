const STAGE_WIDTH=960;
const STAGE_HEIGHT=720;
const GRID_COLUMNS=32;
const GRID_ROWS=24;
const GRID_LEFT=400;
const GRID_TOP=108;
const GRID_WIDTH=512;
const GRID_HEIGHT=384;
const WAVEFORMS=["12.5%","25%","50%","triangle","noise"];
const WAVEFORM_COSTUMES=["12.5%","25%","50%","triangle","noise"];
const NOTE_SOURCE_SETS=[
  [],["pulse125"],["pulse25"],["pulse50"],["triangle"],["noise"],
  ["pulse125","triangle"],["pulse25","triangle"],["pulse50","triangle"],
  ["pulse125","noise"],["pulse25","noise"],["pulse50","noise"],
  ["pulse125","triangle","noise"],["pulse25","triangle","noise"],["pulse50","triangle","noise"],
  ["triangle","noise"]
];
const SOURCE_SOUND_PREFIX={pulse125:"s0",pulse25:"s1",pulse50:"s2",triangle:"tri",noise:"noise"};
const SOURCE_WAVEFORM_INDEX={pulse125:0,pulse25:1,pulse50:2,triangle:3,noise:4};
const $=selector=>document.querySelector(selector);
const canvas=$("#music-maker");
const context=canvas.getContext("2d",{alpha:false});
const fileInput=$("#project-file");
const audioContextClass=window.AudioContext||window.webkitAudioContext;

let scratchProject=null;
let sprites=[];
let spriteImages=new Map();
let noteImages=[];
let backgroundImage=null;
let audioContext=null;
let audioBuffers=new Map();
let activeSources=new Set();
let selectedWaveform=0;
let selectedTool="draw";
let currentPage=0;
let bpm=150;
let isLooping=false;
let isPlaying=false;
let isPlayingAll=false;
let helpVisible=false;
let helpPage=0;
let playStep=0;
let playTimer=null;
let pages=[createPage()];
let pointerDown=false;
let lastPaintedCell="";


function createPage(){
  return Array.from({length:GRID_ROWS},()=>Array(GRID_COLUMNS).fill(0));
}

function getSprite(name){
  return sprites.find(sprite=>sprite.target.name===name);
}

function getCostume(sprite,name){
  return sprite.target.costumes.findIndex(costume=>costume.name===name);
}

function setCostume(sprite,name){
  if(!sprite)return;
  const index=getCostume(sprite,name);
  if(index>=0)sprite.costumeIndex=index;
}

function setStatus(message,duration=1800){
  canvas.title=message;
  if(duration>1800)setTimeout(()=>{if(canvas.title===message)canvas.title="8-Bit Music Maker";},duration);
}

function imageForCostume(costume){
  return spriteImages.get(costume.md5ext);
}

function loadImage(path){
  return new Promise((resolve,reject)=>{
    const image=new Image();
    image.onload=()=>resolve(image);
    image.onerror=()=>reject(new Error("Could not load original project image: "+path));
    image.src=path;
  });
}

async function loadProjectAssets(){
  const response=await fetch("./assets/scratch-project/project.json");
  if(!response.ok)throw new Error("Could not load the recovered Scratch project definition ("+response.status+").");
  scratchProject=await response.json();
  const stageTarget=scratchProject.targets.find(target=>target.isStage);
  const stageCostume=stageTarget.costumes[stageTarget.currentCostume||0];
  backgroundImage=await loadImage("./media/"+stageCostume.md5ext);
  sprites=scratchProject.targets
    .filter(target=>!target.isStage)
    .map(target=>({target,costumeIndex:target.currentCostume||0,visible:target.visible!==false}))
    .sort((a,b)=>a.target.layerOrder-b.target.layerOrder);
  const costumeFiles=new Set();
  for(const sprite of sprites){
    for(const costume of sprite.target.costumes)costumeFiles.add(costume.md5ext);
  }
  await Promise.all([...costumeFiles].map(async costumeFile=>{
    const image=await loadImage("./media/"+costumeFile);
    spriteImages.set(costumeFile,image);
  }));
  const noteTarget=scratchProject.targets.find(target=>target.name==="note");
  noteImages=noteTarget.costumes.map(costume=>imageForCostume(costume));
  draw();
}

function getSpriteBounds(sprite){
  const costume=sprite.target.costumes[sprite.costumeIndex];
  const image=imageForCostume(costume);
  if(!image)return null;
  const centerX=(240+sprite.target.x)*2;
  const centerY=(180-sprite.target.y)*2;
  const left=centerX-costume.rotationCenterX;
  const top=centerY-costume.rotationCenterY;
  return {left,top,right:left+image.width,bottom:top+image.height};
}

function drawSprite(sprite){
  if(!sprite.visible)return;
  const costume=sprite.target.costumes[sprite.costumeIndex];
  if(!costume)return;
  const image=imageForCostume(costume);
  if(!image)return;
  const bounds=getSpriteBounds(sprite);
  context.drawImage(image,bounds.left,bounds.top);
}

function drawNotes(){
  const page=pages[currentPage];
  const cellWidth=GRID_WIDTH/GRID_COLUMNS;
  const cellHeight=GRID_HEIGHT/GRID_ROWS;
  for(let row=0;row<GRID_ROWS;row++){
    for(let column=0;column<GRID_COLUMNS;column++){
      const value=page[row][column];
      if(!value)continue;
      const costumeIndex=Math.max(0,Math.min(14,value-1));
      const image=noteImages[costumeIndex];
      if(!image)continue;
      const left=GRID_LEFT+column*cellWidth+(cellWidth-image.width)/2;
      const top=GRID_TOP+row*cellHeight+(cellHeight-image.height)/2;
      context.drawImage(image,left,top);
    }
  }
}

function drawPlayhead(){
  if(!isPlaying)return;
  const playhead=getSprite("playhead");
  const costume=playhead?.target.costumes.find(item=>item.name==="playhead");
  const image=costume?imageForCostume(costume):null;
  if(!image)return;
  const cellWidth=GRID_WIDTH/GRID_COLUMNS;
  const x=GRID_LEFT+playStep*cellWidth;
  context.drawImage(image,x-1,GRID_TOP);
}

function draw(){
  if(!backgroundImage)return;
  context.clearRect(0,0,STAGE_WIDTH,STAGE_HEIGHT);
  context.drawImage(backgroundImage,0,0);
  for(const sprite of sprites)drawSprite(sprite);
  drawNotes();
  drawPlayhead();
}

function updateWaveformSprites(){
  const costumes=[
    ["125-neutral","125-select"],
    ["25-neutral","25-select"],
    ["50-neutral","50-select"],
    ["tri-neutral","tri-select"],
    ["noise-neutral","noise-select"]
  ];
  WAVEFORM_COSTUMES.forEach((name,index)=>{
    const sprite=getSprite(name);
    if(sprite)setCostume(sprite,costumes[index][index===selectedWaveform?1:0]);
  });
  draw();
}

function updateLoopSprite(){
  const sprite=getSprite("lp");
  if(sprite)setCostume(sprite,isLooping?"loop-on-neutral":"loop-off-neutral");
  draw();
}

function updatePlaybackSprites(){
  const play=getSprite("play");
  const fullPlay=getSprite("fullplay");
  if(play)setCostume(play,isPlaying?"stop-neutral":"play-neutral");
  if(fullPlay)setCostume(fullPlay,isPlayingAll?"stop-neutral":"fullplay-neutral");
  draw();
}

function updateTempoDigits(){
  const digits=String(Math.round(bpm)).padStart(3,"0").slice(-3).split("");
  ["tmp l3","tmp l2","tmp l1"].forEach((name,index)=>{
    const sprite=getSprite(name);
    if(sprite)setCostume(sprite,digits[index]);
  });
  draw();
}

function updatePageDigits(){
  const currentDigits=String(currentPage+1).padStart(2,"0").slice(-2).split("");
  const totalDigits=String(pages.length).padStart(2,"0").slice(-2).split("");
  [["0",currentDigits[0]],["1",currentDigits[1]],["2",totalDigits[0]],["3",totalDigits[1]]].forEach(([name,digit])=>{
    const sprite=getSprite(name);
    if(sprite){
      setCostume(sprite,digit);
      sprite.visible=digit!=="0";
    }
  });
  draw();
}

function updateEraserSprite(){
  const eraser=getSprite("eraser");
  if(eraser)setCostume(eraser,selectedTool==="erase"?"eraser-hover":"eraser-neutral");
  draw();
}

function showHelp(){
  helpVisible=true;
  helpPage=0;
  const help=getSprite("help3");
  const next=getSprite("next2");
  const close=getSprite("red x");
  if(help){help.visible=true;help.costumeIndex=0;}
  if(next)next.visible=true;
  if(close)close.visible=true;
  draw();
}

function hideHelp(){
  helpVisible=false;
  for(const name of ["help3","next2","red x"]){
    const sprite=getSprite(name);
    if(sprite)sprite.visible=false;
  }
  draw();
}

function nextHelpPage(){
  if(!helpVisible)return;
  if(helpPage>=13){hideHelp();return;}
  helpPage+=1;
  setCostume(getSprite("help3"),String(helpPage+1));
  draw();
}

function getCanvasPoint(event){
  const bounds=canvas.getBoundingClientRect();
  return {
    x:(event.clientX-bounds.left)*STAGE_WIDTH/bounds.width,
    y:(event.clientY-bounds.top)*STAGE_HEIGHT/bounds.height
  };
}

function getGridCell(point){
  const cellWidth=GRID_WIDTH/GRID_COLUMNS;
  const cellHeight=GRID_HEIGHT/GRID_ROWS;
  const column=Math.floor((point.x-GRID_LEFT)/cellWidth);
  const row=Math.floor((point.y-GRID_TOP)/cellHeight);
  if(row<0||row>=GRID_ROWS||column<0||column>=GRID_COLUMNS)return null;
  return {row,column};
}

function setCell(row,column){
  const page=pages[currentPage];
  const currentValue=page[row][column];
  if(selectedTool==="erase"){
    if(currentValue===0)return;
    page[row][column]=0;
  }else{
    const currentSources=currentValue?NOTE_SOURCE_SETS[currentValue]:[];
    const sourceName=["pulse125","pulse25","pulse50","triangle","noise"][selectedWaveform];
    const nextSources=currentSources.includes(sourceName)
      ?currentSources.filter(source=>source!==sourceName)
      :[...currentSources,sourceName];
    page[row][column]=getCostumeValue(nextSources);
  }
  draw();
  if(page[row][column])playCell(row,column,page[row][column]).catch(error=>setStatus(error.message,5000));
}

function getCostumeValue(sources){
  if(!sources.length)return 0;
  const normalized=[...sources].sort((a,b)=>SOURCE_WAVEFORM_INDEX[a]-SOURCE_WAVEFORM_INDEX[b]);
  const index=NOTE_SOURCE_SETS.findIndex(candidate=>candidate.length===normalized.length&&candidate.every((value,i)=>value===normalized[i]));
  return index<0?0:index+1;
}

function hitSprite(point){
  for(let index=sprites.length-1;index>=0;index--){
    const sprite=sprites[index];
    if(!sprite.visible)continue;
    const bounds=getSpriteBounds(sprite);
    if(bounds&&point.x*2>=bounds.left&&point.x*2<=bounds.right&&point.y*2>=bounds.top&&point.y*2<=bounds.bottom)return sprite.target.name;
  }
  return null;
}

function changePage(nextPage){
  currentPage=Math.max(0,Math.min(pages.length-1,nextPage));
  updatePageDigits();
  setStatus("PAGE "+(currentPage+1));
  draw();
}

function addPage(){
  if(pages.length>=99){setStatus("PAGE LIMIT REACHED");return;}
  pages.splice(currentPage+1,0,createPage());
  changePage(currentPage+1);
}

function removePage(){
  if(pages.length<=1){setStatus("CANNOT REMOVE LAST PAGE");return;}
  pages.splice(currentPage,1);
  changePage(Math.min(currentPage,pages.length-1));
}

function setWaveform(index){
  selectedWaveform=index;
  selectedTool="draw";
  updateWaveformSprites();
  updateEraserSprite();
  setStatus(WAVEFORMS[index].toUpperCase());
}

function stopPlayback(){
  if(playTimer!==null)clearTimeout(playTimer);
  playTimer=null;
  isPlaying=false;
  isPlayingAll=false;
  playStep=0;
  for(const source of activeSources){
    try{source.stop();}catch(error){if(error.name!=="InvalidStateError")throw error;}
  }
  activeSources.clear();
  updatePlaybackSprites();
}

async function ensureAudio(){
  if(!audioContext){
    if(!audioContextClass)throw new Error("Web Audio is not supported by this browser.");
    audioContext=new audioContextClass();
  }
  if(audioContext.state==="suspended")await audioContext.resume();
}

async function loadSoundBuffer(path){
  if(!audioBuffers.has(path)){
    const response=await fetch(path);
    if(!response.ok)throw new Error("Could not load original sound "+path+" ("+response.status+").");
    const buffer=await response.arrayBuffer();
    audioBuffers.set(path,audioContext.decodeAudioData(buffer));
  }
  return audioBuffers.get(path);
}

async function playSound(path,when=audioContext.currentTime){
  const buffer=await loadSoundBuffer(path);
  const source=audioContext.createBufferSource();
  source.buffer=buffer;
  source.connect(audioContext.destination);
  source.onended=()=>{activeSources.delete(source);source.disconnect();};
  activeSources.add(source);
  source.start(when);
}

async function playCell(row,column,value){
  await ensureAudio();
  const sources=NOTE_SOURCE_SETS[value]||[];
  const sampleNumber=GRID_ROWS-row;
  for(const source of sources){
    const prefix=SOURCE_SOUND_PREFIX[source];
    const file=getSoundFile(prefix+"-"+sampleNumber);
    if(file)playSound("./media/"+file);
  }
}

function getSoundFile(soundName){
  const noteTarget=scratchProject.targets.find(target=>target.name==="note");
  return noteTarget?.sounds.find(sound=>sound.name===soundName)?.md5ext||null;
}

async function playCurrentStep(){
  if(!isPlaying)return;
  const page=pages[currentPage];
  for(let row=0;row<GRID_ROWS;row++){
    const value=page[row][playStep];
    if(value)playCell(row,playStep,value).catch(error=>setStatus(error.message,5000));
  }
  draw();
  playStep+=1;
  if(playStep>=GRID_COLUMNS){
    if(isPlayingAll&&currentPage<pages.length-1){
      currentPage+=1;
      playStep=0;
      updatePageDigits();
    }else if(isLooping){
      playStep=0;
      if(isPlayingAll)currentPage=0;
    }else{
      stopPlayback();
      return;
    }
  }
  const interval=60000/Math.max(30,Math.min(300,bpm))/4;
  playTimer=setTimeout(playCurrentStep,interval);
}

async function startPlayback(allPages=false){
  if(isPlaying){stopPlayback();return;}
  await ensureAudio();
  isPlaying=true;
  isPlayingAll=allPages;
  playStep=0;
  if(allPages)currentPage=0;
  updatePageDigits();
  updatePlaybackSprites();
  playCurrentStep();
}

function toggleLoop(){
  isLooping=!isLooping;
  updateLoopSprite();
  setStatus(isLooping?"LOOP ON":"LOOP OFF");
}

function adjustTempo(amount){
  bpm=Math.max(30,Math.min(300,bpm+amount));
  updateTempoDigits();
  setStatus("TEMPO "+bpm+" BPM");
}

function getProjectData(){
  return {format:"8-bit-music-maker",version:1,bpm,loop:isLooping,currentPage,pages};
}

function exportProject(){
  const blob=new Blob([JSON.stringify(getProjectData(),null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement("a");
  anchor.href=url;
  anchor.download="8-bit-music-maker.json";
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  setStatus("PROJECT EXPORTED");
}

async function showProjectCode(){
  exportProject();
  const code=JSON.stringify(getProjectData());
  try{
    if(navigator.clipboard?.writeText){
      await navigator.clipboard.writeText(code);
      setStatus("PROJECT CODE COPIED");
      return;
    }
  }catch(error){
    console.warn("Clipboard access was unavailable; showing the project code instead.",error);
  }
  window.prompt("Copy your 8-Bit Music Maker project code:",code);
}

function promptForProjectCode(){
  const code=window.prompt("Paste an 8-Bit Music Maker project code or JSON:");
  if(!code)return;
  try{importProject(JSON.parse(code));}
  catch(error){setStatus("IMPORT ERROR: "+error.message,5000);}
}

function loadExampleSong(){
  const exampleList=scratchProject.targets.find(target=>target.isStage).lists;
  const examples=Object.values(exampleList).find(list=>list[0]==="example songs")?.[1]||[];
  const pointers=Object.values(exampleList).find(list=>list[0]==="example song pointers")?.[1]||[];
  const songCount=Math.floor(pointers.length/2);
  const answer=window.prompt("Load which sample song? (Enter a number from 1-"+songCount+", leave blank to cancel)");
  if(answer===null||answer.trim()==="")return;
  const songNumber=Number(answer);
  if(!Number.isInteger(songNumber)||songNumber<1||songNumber>songCount){
    setStatus("INVALID SAMPLE SONG NUMBER",3500);
    return;
  }
  const start=Number(pointers[(songNumber-1)*2])-1;
  const end=Number(pointers[(songNumber-1)*2+1]);
  const songPages=examples.slice(start,end).map((encodedPage,pageIndex)=>{
    const values=encodedPage.trim().split(/\s+/).map(value=>Number.parseInt(value,10));
    if(values.length!==GRID_ROWS*GRID_COLUMNS||values.some(value=>!Number.isInteger(value)||value<0||value>15)){
      throw new Error("The original sample song contains invalid page data at page "+(pageIndex+1)+".");
    }
    return Array.from({length:GRID_ROWS},(_,row)=>values.slice(row*GRID_COLUMNS,(row+1)*GRID_COLUMNS));
  });
  if(!songPages.length)throw new Error("The selected original sample song has no pages.");
  pages=songPages;
  currentPage=0;
  const tempoValues=Object.values(exampleList).find(list=>list[0]==="example song tempos")?.[1]||[];
  const tempoValue=tempoValues[songNumber-1];
  if(tempoValue!==undefined)bpm=Math.max(30,Math.min(300,Math.floor(Number(tempoValue)/10)||150));
  stopPlayback();
  updateTempoDigits();
  updatePageDigits();
  draw();
  setStatus("SAMPLE SONG "+songNumber+" LOADED");
}

function importProject(value){
  if(!value||value.format!=="8-bit-music-maker"||!Array.isArray(value.pages)||!value.pages.length)throw new Error("This is not an 8-Bit Music Maker JSON project.");
  const importedPages=value.pages.map((page,index)=>{
    if(!Array.isArray(page)||page.length!==GRID_ROWS||page.some(row=>!Array.isArray(row)||row.length!==GRID_COLUMNS||row.some(cell=>!Number.isInteger(cell)||cell<0||cell>15)))throw new Error("Page "+(index+1)+" has an invalid 24 × 24 note grid.");
    return page.map(row=>[...row]);
  });
  pages=importedPages;
  currentPage=Math.max(0,Math.min(pages.length-1,Number(value.currentPage)||0));
  bpm=Math.max(30,Math.min(300,Number(value.bpm)||150));
  isLooping=Boolean(value.loop);
  updateLoopSprite();
  updateTempoDigits();
  updatePageDigits();
  draw();
  setStatus("PROJECT IMPORTED");
}

function importProjectFile(file){
  const reader=new FileReader();
  reader.onload=()=>{
    try{importProject(JSON.parse(reader.result));}
    catch(error){setStatus("IMPORT ERROR: "+error.message,5000);}
  };
  reader.onerror=()=>setStatus("COULD NOT READ PROJECT FILE",5000);
  reader.readAsText(file);
}

function handleSpriteClick(name){
  if(WAVEFORM_COSTUMES.includes(name)){
    setWaveform(WAVEFORM_COSTUMES.indexOf(name));
    return;
  }
  switch(name){
    case "play":startPlayback(false).catch(error=>setStatus(error.message,5000));break;
    case "fullplay":startPlayback(true).catch(error=>setStatus(error.message,5000));break;
    case "lp":toggleLoop();break;
    case "first":changePage(0);break;
    case "prev":changePage(currentPage-1);break;
    case "next":changePage(currentPage+1);break;
    case "last":changePage(pages.length-1);break;
    case "addpage":addPage();break;
    case "rmpage":removePage();break;
    case "eraser":selectedTool=selectedTool==="erase"?"draw":"erase";updateEraserSprite();setStatus(selectedTool==="erase"?"ERASER":"DRAW");break;
    case "tmp":adjustTempo(5);break;
    case "get":showProjectCode().catch(error=>setStatus(error.message,5000));break;
    case "import":promptForProjectCode();break;
    case "sample":try{loadExampleSong();}catch(error){setStatus(error.message,5000);}break;
    case "help":showHelp();break;
    case "next2":nextHelpPage();break;
    case "red x":hideHelp();break;
    default:break;
  }
}

function handlePointerDown(event){
  const point=getCanvasPoint(event);
  if(helpVisible){
    const spriteName=hitSprite(point);
    if(spriteName==="next2"||spriteName==="red x")handleSpriteClick(spriteName);
    return;
  }
  const cell=getGridCell(point);
  if(cell){
    pointerDown=true;
    lastPaintedCell="";
    setCell(cell.row,cell.column);
    lastPaintedCell=cell.row+":"+cell.column;
    canvas.setPointerCapture(event.pointerId);
    return;
  }
  const spriteName=hitSprite(point);
  if(spriteName)handleSpriteClick(spriteName);
}

function handlePointerMove(event){
  if(!pointerDown)return;
  const cell=getGridCell(getCanvasPoint(event));
  if(!cell)return;
  const key=cell.row+":"+cell.column;
  if(key===lastPaintedCell)return;
  lastPaintedCell=key;
  setCell(cell.row,cell.column);
}

function handlePointerUp(){
  pointerDown=false;
  lastPaintedCell="";
}

function handleKeyDown(event){
  if(helpVisible&&event.key==="Escape"){hideHelp();return;}
  if(event.target instanceof HTMLInputElement||event.target instanceof HTMLTextAreaElement)return;
  if(event.code==="Space"){event.preventDefault();startPlayback(false).catch(error=>setStatus(error.message,5000));}
  else if(event.key==="ArrowLeft")changePage(currentPage-1);
  else if(event.key==="ArrowRight")changePage(currentPage+1);
  else if(event.key>="1"&&event.key<="5")setWaveform(Number(event.key)-1);
  else if(event.key==="Delete"||event.key==="Backspace"){selectedTool="erase";updateEraserSprite();}
  else if(event.key==="+"||event.key==="=")adjustTempo(1);
  else if(event.key==="-")adjustTempo(-1);
  else if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="s"){event.preventDefault();exportProject();}
  else if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="o"){event.preventDefault();fileInput.click();}
}

function initializeControls(){
  canvas.addEventListener("pointerdown",handlePointerDown);
  canvas.addEventListener("pointermove",handlePointerMove);
  canvas.addEventListener("pointerup",handlePointerUp);
  canvas.addEventListener("pointercancel",handlePointerUp);
  window.addEventListener("keydown",handleKeyDown);
  fileInput.addEventListener("change",()=>{
    const file=fileInput.files?.[0];
    if(file)importProjectFile(file);
    fileInput.value="";
  });
  window.addEventListener("blur",handlePointerUp);
}

async function start(){
  initializeControls();
  try{
    await loadProjectAssets();
    updateWaveformSprites();
    updateLoopSprite();
    updateTempoDigits();
    updatePageDigits();
    setStatus("READY");
  }catch(error){
    console.error(error);
    context.fillStyle="#000";
    context.fillRect(0,0,STAGE_WIDTH,STAGE_HEIGHT);
    context.fillStyle="#fff";
    context.font="24px monospace";
    context.fillText("Could not load original project assets.",40,80);
    context.font="16px monospace";
    context.fillText(error.message,40,116);
  }
}

start();
