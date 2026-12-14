const STAGE_WIDTH=960;
const STAGE_HEIGHT=720;
const STAGE_SCALE=2;
const FRAME_MS=1000/60;
const MAX_WAIT_SECONDS=3600;
const MAX_REPEAT_COUNT=100000;
const EXCLUDED_TARGETS=new Set(["get","import","turbo"]);
const MENU_OPCODES=new Set([
  "looks_costume",
  "looks_backdrops",
  "sound_sounds_menu",
  "sensing_touchingobjectmenu",
  "sensing_keyoptions",
  "sensing_of_object_menu"
]);

export class ScratchRuntime {
  constructor(projectData, imageAssets, canvas, context) {
    this.projectData=projectData;
    this.imageAssets=imageAssets;
    this.canvas=canvas;
    this.context=context;
    this.audioContext=null;
    this.audioContextClass=window.AudioContext||window.webkitAudioContext;
    this.soundBuffers=new Map();
    this.soundSources=new Set();
    this.targets=[];
    this.targetByName=new Map();
    this.variables=new Map();
    this.lists=new Map();
    this.procedures=new Map();
    this.threads=new Set();
    this.broadcastHistory=[];
    this.stamps=[];
    this.imagePixelCache=new Map();
    this.collisionSurface=document.createElement("canvas");
    this.collisionSurface.width=STAGE_WIDTH;
    this.collisionSurface.height=STAGE_HEIGHT;
    this.collisionContext=this.collisionSurface.getContext("2d",{willReadFrequently:true});
    this.collisionCache=new Map();
    this.renderVersion=0;
    this.visibleLists=new Set();
    this.monitors=new Map();
    this.keysDown=new Set();
    this.mouseDown=false;
    this.mouseX=-10000;
    this.mouseY=-10000;
    this.answer="";
    this.tempo=150;
    this.timerStartedAt=performance.now();
    this.running=false;
    this.frameHandle=0;
    this.currentBackdrop=0;
    this.lastError=null;
    this._nextThreadId=1;
    this.initializeProject();
    this.initializeMonitors();
  }

  initializeProject() {
    for(const targetData of this.projectData.targets) {
      const target={
        data:targetData,
        name:targetData.name,
        isStage:Boolean(targetData.isStage),
        x:Number(targetData.x)||0,
        y:Number(targetData.y)||0,
        size:Number(targetData.size)||100,
        direction:Number(targetData.direction)||90,
        visible:targetData.visible!==false,
        suppressed:targetData.name==="turbo",
        costumeIndex:Number(targetData.currentCostume)||0,
        layer:Number(targetData.layerOrder)||0,
        volume:Number(targetData.volume??100),
        effects:{ghost:0},
        sayText:"",
        sayUntil:0,
        sounds:targetData.sounds||[],
        costumes:targetData.costumes||[],
        procedures:new Map()
      };
      this.targets.push(target);
      this.targetByName.set(target.name,target);
      for(const [id,entry] of Object.entries(targetData.variables||{})) {
        this.variables.set(id,entry[1]);
      }
      for(const [id,entry] of Object.entries(targetData.lists||{})) {
        this.lists.set(id,[...entry[1]]);
      }
    }

    const stage=this.targets.find(target=>target.isStage);
    const stageVariables=stage?.data.variables||{};
    const tempoEntry=Object.entries(stageVariables).find(([,entry])=>entry[0]==="bpm");
    if(tempoEntry)this.tempo=Number(tempoEntry[1][1])||150;

    for(const target of this.targets) {
      for(const [id,block] of Object.entries(target.data.blocks||{})) {
        if(block.opcode!=="procedures_definition")continue;
        const prototypeId=block.inputs?.custom_block?.[1];
        const prototype=target.data.blocks[prototypeId];
        const procedureCode=prototype?.mutation?.proccode;
        if(procedureCode)target.procedures.set(procedureCode,{definitionId:id,firstBlockId:block.next,prototype});
      }
    }
  }

  initializeMonitors() {
    for(const monitor of this.projectData.monitors||[]) {
      this.monitors.set(monitor.id,{...monitor,visible:Boolean(monitor.visible)});
      if(monitor.mode==="list"&&monitor.visible)this.visibleLists.add(monitor.id);
    }
  }

  start() {
    if(this.running)return;
    this.running=true;
    this.timerStartedAt=performance.now();
    for(const target of this.targets) {
      if(EXCLUDED_TARGETS.has(target.name))continue;
      const blocks=target.data.blocks||{};
      for(const [id,block] of Object.entries(blocks)) {
        if(block.topLevel&&block.opcode==="event_whenflagclicked")this.startThread(target,id,"green-flag");
      }
    }

    // The TurboWarp logo/flag animation only sets this editor-ready flag and
    // hides the cover. Start in that post-intro state without the branded gate.
    Promise.resolve().then(()=>{
      const stage=this.targets.find(target=>target.isStage);
      const pastIntro=Object.entries(stage?.data.variables||{}).find(([,entry])=>entry[0]==="past intro");
      if(pastIntro)this.variables.set(pastIntro[0],1);
      this.dispatchBroadcast("cturbo");
      this.render();
    });

    this.render();
    this.frameHandle=requestAnimationFrame(()=>this.animate());
  }

  stop() {
    this.running=false;
    for(const thread of this.threads)thread.active=false;
    if(this.frameHandle)cancelAnimationFrame(this.frameHandle);
    this.frameHandle=0;
    this.stopAllSounds();
  }

  animate() {
    if(!this.running)return;
    this.render();
    this.frameHandle=requestAnimationFrame(()=>this.animate());
  }

  startAudioFromGesture() {
    if(!this.audioContext&&this.audioContextClass)this.audioContext=new this.audioContextClass();
    if(this.audioContext?.state==="suspended")this.audioContext.resume().catch(error=>this.reportError(error));
  }

  getStagePoint(event) {
    const bounds=this.canvas.getBoundingClientRect();
    return {
      x:(event.clientX-bounds.left)*STAGE_WIDTH/bounds.width,
      y:(event.clientY-bounds.top)*STAGE_HEIGHT/bounds.height
    };
  }

  updateMouse(point) {
    this.mouseX=point.x/STAGE_SCALE-240;
    this.mouseY=180-point.y/STAGE_SCALE;
  }

  handlePointerMove(event) {
    this.updateMouse(this.getStagePoint(event));
  }

  handleWindowBlur() {
    this.mouseDown=false;
    this.keysDown.clear();
    this.mouseX=-10000;
    this.mouseY=-10000;
    this.render();
  }

  handlePointerDown(event) {
    if(event.button!==undefined&&event.button!==0)return;
    this.startAudioFromGesture();
    this.updateMouse(this.getStagePoint(event));
    this.mouseDown=true;
    const target=this.hitTest(this.getStagePoint(event));
    if(target)this.dispatchSpriteClick(target);
    this.render();
  }

  handlePointerUp(event) {
    if(event)this.updateMouse(this.getStagePoint(event));
    this.mouseDown=false;
    this.render();
  }

  handleKeyDown(event) {
    this.startAudioFromGesture();
    const key=this.normalizeKey(event.key);
    const wasPressed=this.keysDown.has(key);
    this.keysDown.add(key);
    if(key==="space")event.preventDefault();
    if(wasPressed||event.repeat)return;
    for(const target of this.targets) {
      if(EXCLUDED_TARGETS.has(target.name))continue;
      const blocks=target.data.blocks||{};
      for(const [id,block] of Object.entries(blocks)) {
        if(!block.topLevel||block.opcode!=="event_whenkeypressed")continue;
        if(this.normalizeKey(block.fields?.KEY_OPTION?.[0])===key)this.startThread(target,id,"key");
      }
    }
  }

  handleKeyUp(event) {
    this.keysDown.delete(this.normalizeKey(event.key));
  }

  normalizeKey(key) {
    const value=String(key??"").toLowerCase();
    if(value===" "||value==="spacebar")return "space";
    if(value==="arrowleft")return "left arrow";
    if(value==="arrowright")return "right arrow";
    if(value==="arrowup")return "up arrow";
    if(value==="arrowdown")return "down arrow";
    if(value==="escape")return "escape";
    if(value==="enter")return "enter";
    if(value==="backspace")return "backspace";
    return value;
  }

  dispatchSpriteClick(target) {
    if(!this.running||!target.visible||target.suppressed||EXCLUDED_TARGETS.has(target.name))return;
    for(const [id,block] of Object.entries(target.data.blocks||{})) {
      if(block.topLevel&&block.opcode==="event_whenthisspriteclicked")this.startThread(target,id,"sprite-click");
    }
  }

  dispatchBroadcast(message) {
    this.broadcastHistory.push({message,time:performance.now()});
    if(this.broadcastHistory.length>100)this.broadcastHistory.shift();
    const started=[];
    for(const target of this.targets) {
      if(EXCLUDED_TARGETS.has(target.name))continue;
      for(const [id,block] of Object.entries(target.data.blocks||{})) {
        if(!block.topLevel||block.opcode!=="event_whenbroadcastreceived")continue;
        if(String(block.fields?.BROADCAST_OPTION?.[0]??"")!==String(message))continue;
        started.push(this.startThread(target,id,"broadcast"));
      }
    }
    return started;
  }

  startThread(target,hatId,reason) {
    const hat=target.data.blocks?.[hatId];
    if(!hat?.next||!this.running)return null;
    const thread={
      id:this._nextThreadId++,
      target,
      hatId,
      reason,
      active:true,
      instructionCount:0,
      callDepth:0,
      warpDepth:0,
      promise:null
    };
    this.threads.add(thread);
    // Queue every receiver before running any of them. Scratch broadcasts start
    // their listeners concurrently; executing a blocking prompt while enumerating
    // listeners would otherwise prevent later listeners from starting.
    thread.promise=Promise.resolve().then(()=>this.runStack(thread,hat.next)).catch(error=>{
      if(error?.name!=="ScratchThreadStopped")this.reportError(error,target,hatId);
    }).finally(()=>this.threads.delete(thread));
    return thread;
  }

  reportError(error,target,blockId) {
    this.lastError=error;
    console.error("Scratch port runtime error",{
      target:target?.name,
      blockId,
      error
    });
  }

  async runStack(thread,firstBlockId) {
    let blockId=firstBlockId;
    while(thread.active&&this.running&&blockId) {
      const block=thread.target.data.blocks?.[blockId];
      if(!block)break;
      const nextBlockId=block.next;
      const result=this.executeCommand(thread,block);
      if(result&&typeof result.then==="function")await result;
      blockId=nextBlockId;
      thread.instructionCount+=1;
      if(thread.instructionCount%120===0&&thread.warpDepth===0)await this.waitMilliseconds(0);
    }
  }

  executeCommand(thread,block) {
    const target=thread.target;
    switch(block.opcode) {
      case "control_if":
        return this.toBoolean(this.getInput(thread,block,"CONDITION"))
          ?this.runStack(thread,this.getSubstackId(block,"SUBSTACK"))
          :null;
      case "control_if_else":
        return this.runStack(thread,this.getSubstackId(block,this.toBoolean(this.getInput(thread,block,"CONDITION"))?"SUBSTACK":"SUBSTACK2"));
      case "control_repeat":
        return this.repeatStack(thread,this.getSubstackId(block,"SUBSTACK"),this.toNumber(this.getInput(thread,block,"TIMES")));
      case "control_forever":
        return this.foreverStack(thread,this.getSubstackId(block,"SUBSTACK"));
      case "control_repeat_until":
        return this.repeatUntilStack(thread,this.getSubstackId(block,"SUBSTACK"),()=>this.toBoolean(this.getInput(thread,block,"CONDITION")));
      case "control_wait":
        return this.waitSeconds(this.getInput(thread,block,"DURATION"));
      case "control_wait_until":
        return this.waitUntil(thread,()=>this.toBoolean(this.getInput(thread,block,"CONDITION")));
      case "control_stop":
        this.stopByOption(thread,block.fields?.STOP_OPTION?.[0]||"this script");
        return null;
      case "procedures_call":
        return this.callProcedure(thread,block);
      case "event_broadcast":
        this.dispatchBroadcast(this.getInput(thread,block,"BROADCAST_INPUT"));
        return null;
      case "event_broadcastandwait":
        return Promise.all(this.dispatchBroadcast(this.getInput(thread,block,"BROADCAST_INPUT")).map(item=>item?.promise||Promise.resolve()));
      case "data_setvariableto":
        this.setVariable(block.fields?.VARIABLE?.[1],this.getInput(thread,block,"VALUE"));
        return null;
      case "data_changevariableby": {
        const id=block.fields?.VARIABLE?.[1];
        this.setVariable(id,this.toNumber(this.variables.get(id))+this.toNumber(this.getInput(thread,block,"VALUE")));
        return null;
      }
      case "data_addtolist": {
        const id=block.fields?.LIST?.[1];
        if(this.lists.has(id))this.lists.get(id).push(this.getInput(thread,block,"ITEM"));
        return null;
      }
      case "data_deleteoflist":
        this.deleteListItem(block.fields?.LIST?.[1],this.getInput(thread,block,"INDEX"));
        return null;
      case "data_insertatlist":
        this.insertListItem(block.fields?.LIST?.[1],this.getInput(thread,block,"ITEM"),this.getInput(thread,block,"INDEX"));
        return null;
      case "data_replaceitemoflist":
        this.replaceListItem(block.fields?.LIST?.[1],this.getInput(thread,block,"INDEX"),this.getInput(thread,block,"ITEM"));
        return null;
      case "data_showlist":
        this.setListVisible(block.fields?.LIST?.[1],true);
        return null;
      case "data_hidelist":
        this.setListVisible(block.fields?.LIST?.[1],false);
        return null;
      case "looks_switchcostumeto":
        this.switchCostume(target,this.getInput(thread,block,"COSTUME"));
        return null;
      case "looks_switchbackdroptoandwait":
        this.switchBackdrop(this.getInput(thread,block,"BACKDROP"));
        return null;
      case "looks_show":
        target.visible=true;
        return null;
      case "looks_hide":
        target.visible=false;
        return null;
      case "looks_say":
        target.sayText=String(this.getInput(thread,block,"MESSAGE")??"");
        target.sayUntil=0;
        return null;
      case "looks_sayforsecs":
        return this.sayForSeconds(target,this.getInput(thread,block,"MESSAGE"),this.getInput(thread,block,"SECS"));
      case "looks_seteffectto":
        if(String(block.fields?.EFFECT?.[0]||"").toLowerCase()==="ghost")target.effects.ghost=this.clamp(this.toNumber(this.getInput(thread,block,"VALUE")),0,100);
        return null;
      case "looks_cleargraphiceffects":
        target.effects={ghost:0};
        return null;
      case "looks_gotofrontback":
        this.setLayer(target,block.fields?.FRONT_BACK?.[0]||"front");
        return null;
      case "looks_goforwardbackwardlayers":
        this.changeLayer(target,block.fields?.FORWARD_BACKWARD?.[0],this.getInput(thread,block,"NUM"));
        return null;
      case "motion_gotoxy":
        target.x=this.toNumber(this.getInput(thread,block,"X"));
        target.y=this.toNumber(this.getInput(thread,block,"Y"));
        return null;
      case "motion_setx":
        target.x=this.toNumber(this.getInput(thread,block,"X"));
        return null;
      case "motion_sety":
        target.y=this.toNumber(this.getInput(thread,block,"Y"));
        return null;
      case "motion_changexby":
        target.x+=this.toNumber(this.getInput(thread,block,"DX"));
        return null;
      case "motion_changeyby":
        target.y+=this.toNumber(this.getInput(thread,block,"DY"));
        return null;
      case "pen_stamp":
        this.stampSprite(target);
        return null;
      case "pen_clear":
        this.stamps.length=0;
        return null;
      case "sound_play":
        this.playSound(target,this.getInput(thread,block,"SOUND_MENU"),false).catch(error=>this.reportError(error,target,block.id));
        return null;
      case "sound_playuntildone":
        return this.playSound(target,this.getInput(thread,block,"SOUND_MENU"),true);
      case "sound_setvolumeto":
        target.volume=this.clamp(this.toNumber(this.getInput(thread,block,"VOLUME")),0,100);
        return null;
      case "sound_stopallsounds":
        this.stopAllSounds();
        return null;
      case "music_setTempo":
        this.tempo=this.clamp(this.toNumber(this.getInput(thread,block,"TEMPO")),20,500);
        return null;
      case "music_restForBeats":
        return this.waitSeconds(this.toNumber(this.getInput(thread,block,"BEATS"))*60/Math.max(1,this.tempo));
      case "sensing_askandwait":
        try {
          this.answer=window.prompt(String(this.getInput(thread,block,"QUESTION")??""))??"";
        } catch(error) {
          this.answer="";
          this.reportError(error,target,block.id);
        }
        return null;
      case "sensing_resettimer":
        this.timerStartedAt=performance.now();
        return null;
      case "looks_switchbackdroptoandwait":
        this.switchBackdrop(this.getInput(thread,block,"BACKDROP"));
        return null;
      case "looks_backdrops":
      case "looks_costume":
      case "sound_sounds_menu":
      case "sensing_touchingobjectmenu":
      case "sensing_keyoptions":
      case "sensing_of_object_menu":
      case "procedures_definition":
      case "procedures_prototype":
        return null;
      default:
        if(block.opcode.startsWith("event_"))return null;
        return null;
    }
  }

  async repeatStack(thread,substackId,count) {
    const iterations=this.clamp(Math.floor(Number.isFinite(count)?count:0),0,MAX_REPEAT_COUNT);
    for(let index=0;index<iterations&&thread.active&&this.running;index++) {
      if(substackId)await this.runStack(thread,substackId);
      if(thread.active&&this.running&&thread.warpDepth===0)await this.waitMilliseconds(FRAME_MS);
    }
  }

  async foreverStack(thread,substackId) {
    while(thread.active&&this.running) {
      if(substackId)await this.runStack(thread,substackId);
      if(thread.active&&this.running)await this.waitMilliseconds(FRAME_MS);
    }
  }

  async repeatUntilStack(thread,substackId,condition) {
    let iterations=0;
    while(thread.active&&this.running&&!condition()) {
      if(substackId)await this.runStack(thread,substackId);
      iterations+=1;
      if(thread.active&&this.running&&thread.warpDepth===0)await this.waitMilliseconds(FRAME_MS);
      else if(iterations%100===0)await this.waitMilliseconds(0);
    }
  }

  async waitUntil(thread,condition) {
    while(thread.active&&this.running&&!condition())await this.waitMilliseconds(FRAME_MS);
  }

  async sayForSeconds(target,message,duration) {
    const messageText=String(message??"");
    target.sayText=messageText;
    const until=performance.now()+Math.max(0,this.toNumber(duration))*1000;
    target.sayUntil=until;
    await this.waitMilliseconds(Math.max(0,this.toNumber(duration))*1000);
    if(target.sayUntil===until)target.sayText="";
  }

  async waitSeconds(seconds) {
    const milliseconds=this.clamp(this.toNumber(seconds)*1000,0,MAX_WAIT_SECONDS*1000);
    if(milliseconds>0)await this.waitMilliseconds(milliseconds);
  }

  waitMilliseconds(milliseconds) {
    return new Promise(resolve=>setTimeout(resolve,Math.max(0,Math.min(milliseconds,MAX_WAIT_SECONDS*1000))));
  }

  getSubstackId(block,name) {
    const value=block.inputs?.[name]?.[1];
    return typeof value==="string"?value:null;
  }

  async callProcedure(thread,block) {
    const procedureCode=block.mutation?.proccode;
    const procedure=thread.target.procedures.get(procedureCode);
    if(!procedure?.firstBlockId)return;
    thread.callDepth+=1;
    if(thread.callDepth>64)throw new Error("Scratch custom block recursion limit exceeded: "+procedureCode);
    const warp=procedure.prototype?.mutation?.warp==="true";
    if(warp)thread.warpDepth+=1;
    try {
      await this.runStack(thread,procedure.firstBlockId);
    } finally {
      if(warp)thread.warpDepth-=1;
      thread.callDepth-=1;
    }
  }

  stopByOption(thread,option) {
    if(option==="this script") {
      thread.active=false;
      return;
    }
    if(option==="all") {
      for(const activeThread of this.threads)activeThread.active=false;
      this.running=false;
      return;
    }
    if(option==="other scripts in stage") {
      for(const activeThread of this.threads) {
        if(activeThread!==thread&&activeThread.target.isStage)activeThread.active=false;
      }
      return;
    }
    if(option==="other scripts in sprite") {
      for(const activeThread of this.threads) {
        if(activeThread!==thread&&activeThread.target===thread.target)activeThread.active=false;
      }
    }
  }

  getInput(thread,block,inputName) {
    const input=block.inputs?.[inputName];
    if(!input)return 0;
    const primary=input[1];
    if(typeof primary==="string"&&thread.target.data.blocks?.[primary]) {
      return this.evaluateReporter(thread,thread.target.data.blocks[primary]);
    }
    if(Array.isArray(primary))return this.evaluateLiteral(thread,primary);
    if(primary!==undefined&&primary!==null)return primary;
    if(Array.isArray(input[2]))return this.evaluateLiteral(thread,input[2]);
    return 0;
  }

  evaluateLiteral(thread,literal) {
    if(!Array.isArray(literal))return literal??"";
    const type=literal[0];
    const value=literal[1];
    if(type===12)return this.variables.get(literal[2])??0;
    if(type===13)return (this.lists.get(literal[2])||[]).join(" ");
    if(type===11)return String(value??"");
    return value??"";
  }

  evaluateReporter(thread,block) {
    const target=thread.target;
    switch(block.opcode) {
      case "operator_equals":
        return this.compareEquals(this.getInput(thread,block,"OPERAND1"),this.getInput(thread,block,"OPERAND2"));
      case "operator_gt":
        return this.compareValues(this.getInput(thread,block,"OPERAND1"),this.getInput(thread,block,"OPERAND2"))>0;
      case "operator_lt":
        return this.compareValues(this.getInput(thread,block,"OPERAND1"),this.getInput(thread,block,"OPERAND2"))<0;
      case "operator_add":
        return this.toNumber(this.getInput(thread,block,"NUM1"))+this.toNumber(this.getInput(thread,block,"NUM2"));
      case "operator_subtract":
        return this.toNumber(this.getInput(thread,block,"NUM1"))-this.toNumber(this.getInput(thread,block,"NUM2"));
      case "operator_multiply":
        return this.toNumber(this.getInput(thread,block,"NUM1"))*this.toNumber(this.getInput(thread,block,"NUM2"));
      case "operator_divide": {
        const divisor=this.toNumber(this.getInput(thread,block,"NUM2"));
        return divisor===0?0:this.toNumber(this.getInput(thread,block,"NUM1"))/divisor;
      }
      case "operator_mod": {
        const divisor=this.toNumber(this.getInput(thread,block,"NUM2"));
        if(divisor===0)return 0;
        const dividend=this.toNumber(this.getInput(thread,block,"NUM1"));
        return ((dividend%divisor)+divisor)%divisor;
      }
      case "operator_join":
        return String(this.getInput(thread,block,"STRING1")??"")+String(this.getInput(thread,block,"STRING2")??"");
      case "operator_letter_of": {
        const string=String(this.getInput(thread,block,"STRING")??"");
        const index=this.resolveIndex(this.getInput(thread,block,"LETTER"),string.length);
        return index<0||index>=string.length?"":string.charAt(index);
      }
      case "operator_length":
        return String(this.getInput(thread,block,"STRING")??"").length;
      case "operator_not":
        return !this.toBoolean(this.getInput(thread,block,"OPERAND"));
      case "operator_and":
        return this.toBoolean(this.getInput(thread,block,"OPERAND1"))&&this.toBoolean(this.getInput(thread,block,"OPERAND2"));
      case "operator_or":
        return this.toBoolean(this.getInput(thread,block,"OPERAND1"))||this.toBoolean(this.getInput(thread,block,"OPERAND2"));
      case "data_itemoflist": {
        const list=this.lists.get(block.fields?.LIST?.[1])||[];
        const index=this.resolveIndex(this.getInput(thread,block,"INDEX"),list.length);
        return index>=0&&index<list.length?list[index]:"";
      }
      case "data_lengthoflist":
        return (this.lists.get(block.fields?.LIST?.[1])||[]).length;
      case "data_variable":
        return this.variables.get(block.fields?.VARIABLE?.[1])??0;
      case "looks_costumenumbername":
        return block.fields?.NUMBER_NAME?.[0]==="name"
          ?target.costumes[target.costumeIndex]?.name||""
          :target.costumeIndex+1;
      case "looks_costume":
        return block.fields?.COSTUME?.[0]??"";
      case "looks_backdrops":
        return block.fields?.BACKDROP?.[0]??"";
      case "sound_sounds_menu":
        return block.fields?.SOUND_MENU?.[0]??"";
      case "sensing_touchingobjectmenu":
        return block.fields?.TOUCHINGOBJECTMENU?.[0]??"";
      case "sensing_keyoptions":
        return block.fields?.KEY_OPTION?.[0]??"";
      case "sensing_of_object_menu":
        return block.fields?.OBJECT?.[0]??"";
      case "sensing_touchingobject":
        return this.isTouchingObject(target,this.getInput(thread,block,"TOUCHINGOBJECTMENU"));
      case "sensing_touchingcolor":
        return this.isTouchingColor(target,this.getInput(thread,block,"COLOR"));
      case "sensing_keypressed":
        return this.isKeyPressed(this.getInput(thread,block,"KEY_OPTION"));
      case "sensing_mousedown":
        return this.mouseDown;
      case "sensing_mousex":
        return this.mouseX;
      case "sensing_mousey":
        return this.mouseY;
      case "sensing_timer":
        return (performance.now()-this.timerStartedAt)/1000;
      case "sensing_answer":
        return this.answer;
      case "sensing_of":
        return this.getTargetProperty(this.getInput(thread,block,"OBJECT"),block.fields?.PROPERTY?.[0]);
      case "music_getTempo":
        return this.tempo;
      case "motion_xposition":
        return target.x;
      case "motion_yposition":
        return target.y;
      case "sound_volume":
        return target.volume;
      case "sensing_current":
        return new Date().getMonth()+1;
      case "sensing_username":
        return "";
      default:
        return 0;
    }
  }

  getTargetProperty(targetName,property) {
    const target=this.targetByName.get(String(targetName));
    if(!target)return "";
    switch(String(property).toLowerCase()) {
      case "show":return target.visible;
      case "costume #":return target.costumeIndex+1;
      case "costume name":return target.costumes[target.costumeIndex]?.name||"";
      case "x position":return target.x;
      case "y position":return target.y;
      case "size":return target.size;
      case "direction":return target.direction;
      default:return "";
    }
  }

  resolveIndex(value,length) {
    const text=String(value??"").toLowerCase();
    if(text==="last")return length-1;
    if(text==="random"||text==="any")return length?Math.floor(Math.random()*length):0;
    return Math.floor(this.toNumber(value))-1;
  }

  deleteListItem(id,indexValue) {
    const list=this.lists.get(id);
    if(!list)return;
    if(String(indexValue).toLowerCase()==="all") {
      list.length=0;
      return;
    }
    const index=this.resolveIndex(indexValue,list.length);
    if(index>=0&&index<list.length)list.splice(index,1);
  }

  insertListItem(id,item,indexValue) {
    const list=this.lists.get(id);
    if(!list)return;
    const text=String(indexValue).toLowerCase();
    let index=text==="last"?list.length:text==="any"||text==="random"?Math.floor(Math.random()*(list.length+1)):this.resolveIndex(indexValue,list.length+1);
    index=this.clamp(index,0,list.length);
    list.splice(index,0,item);
  }

  replaceListItem(id,indexValue,item) {
    const list=this.lists.get(id);
    if(!list)return;
    const index=this.resolveIndex(indexValue,list.length);
    if(index>=0&&index<list.length)list[index]=item;
  }

  setListVisible(id,visible) {
    const monitor=this.monitors.get(id);
    if(monitor)monitor.visible=visible;
    if(visible)this.visibleLists.add(id);
    else this.visibleLists.delete(id);
  }

  setVariable(id,value) {
    if(id!==undefined&&id!==null)this.variables.set(id,value);
  }

  switchCostume(target,value) {
    let index=-1;
    if(typeof value==="number"&&Number.isFinite(value)&&target.costumes.length) {
      const rounded=Math.round(value);
      index=((rounded-1)%target.costumes.length+target.costumes.length)%target.costumes.length;
    } else {
      const costumeName=String(value??"");
      index=target.costumes.findIndex(costume=>costume.name===costumeName);
      if(index<0&&target.costumes.length) {
        const numeric=this.toNumber(value);
        const rounded=Math.round(numeric);
        index=((rounded-1)%target.costumes.length+target.costumes.length)%target.costumes.length;
      }
    }
    if(index>=0)target.costumeIndex=index;
  }

  switchBackdrop(value) {
    const stage=this.targets.find(target=>target.isStage);
    if(!stage)return;
    const name=String(value??"");
    const index=stage.costumes.findIndex(costume=>costume.name===name);
    if(index>=0)stage.costumeIndex=index;
    this.currentBackdrop=stage.costumeIndex;
  }

  setLayer(target,direction) {
    const layers=this.targets.filter(item=>!item.isStage);
    const maximum=Math.max(...layers.map(item=>item.layer),0);
    const minimum=Math.min(...layers.map(item=>item.layer),0);
    target.layer=String(direction).toLowerCase()==="back"?minimum-1:maximum+1;
  }

  changeLayer(target,direction,count) {
    const step=Math.max(0,Math.floor(this.toNumber(count)));
    const delta=String(direction).toLowerCase()==="backward"?-step:step;
    target.layer+=delta;
  }

  async loadSoundBuffer(sound) {
    if(!this.audioContext&&this.audioContextClass)this.audioContext=new this.audioContextClass();
    if(!this.audioContext)return null;
    const path="./media/"+sound.md5ext;
    let cached=this.soundBuffers.get(path);
    if(!cached) {
      cached=(async()=>{
        const response=await fetch(path);
        if(!response.ok)throw new Error("Could not load Scratch sound "+sound.name+" ("+response.status+").");
        const encodedAudio=await response.arrayBuffer();
        return this.audioContext.decodeAudioData(encodedAudio);
      })();
      this.soundBuffers.set(path,cached);
    }
    try {
      const buffer=await cached;
      this.soundBuffers.set(path,buffer);
      return buffer;
    } catch(error) {
      if(this.soundBuffers.get(path)===cached)this.soundBuffers.delete(path);
      throw error;
    }
  }

  async preloadSounds() {
    if(!this.audioContextClass)return {loaded:0,failed:0};
    if(!this.audioContext)this.audioContext=new this.audioContextClass();
    const uniqueSounds=new Map();
    for(const target of this.targets) {
      if(EXCLUDED_TARGETS.has(target.name))continue;
      for(const sound of target.sounds) {
        if(!uniqueSounds.has(sound.md5ext))uniqueSounds.set(sound.md5ext,{target,sound});
      }
    }
    const queue=[...uniqueSounds.values()];
    const failures=[];
    let nextIndex=0;
    const worker=async()=>{
      while(nextIndex<queue.length) {
        const entry=queue[nextIndex++];
        try {
          await this.loadSoundBuffer(entry.sound);
        } catch(error) {
          failures.push({target:entry.target,sound:entry.sound,error});
        }
      }
    };
    const workerCount=Math.min(12,queue.length);
    await Promise.all(Array.from({length:workerCount},()=>worker()));
    for(const failure of failures)this.reportError(failure.error,failure.target,"sound:"+failure.sound.name);
    return {loaded:queue.length-failures.length,failed:failures.length};
  }

  async playSound(target,soundName,waitUntilDone) {
    const requestedName=String(soundName??"");
    const numericSoundValue=requestedName.trim()===""?Number.NaN:Number(requestedName);
    const soundIndex=Number.isFinite(numericSoundValue)?Math.round(numericSoundValue):Number.NaN;
    const sound=Number.isInteger(soundIndex)&&soundIndex>=1&&soundIndex<=target.sounds.length
      ?target.sounds[soundIndex-1]
      :target.sounds.find(item=>item.name===requestedName);
    if(!sound)return;
    if(!this.audioContext&&this.audioContextClass)this.audioContext=new this.audioContextClass();
    if(!this.audioContext)return;
    if(this.audioContext.state==="suspended")await this.audioContext.resume();
    const buffer=await this.loadSoundBuffer(sound);
    if(!buffer)return;
    const source=this.audioContext.createBufferSource();
    const gain=this.audioContext.createGain();
    source.buffer=buffer;
    gain.gain.value=this.clamp(target.volume/100,0,1);
    source.connect(gain);
    gain.connect(this.audioContext.destination);
    this.soundSources.add(source);
    source.onended=()=>{
      this.soundSources.delete(source);
      source.disconnect();
      gain.disconnect();
    };
    source.start();
    if(waitUntilDone)await new Promise(resolve=>{
      source.onended=()=>{
        this.soundSources.delete(source);
        source.disconnect();
        gain.disconnect();
        resolve();
      };
    });
  }
  stopAllSounds() {
    for(const source of this.soundSources) {
      try{source.stop();}
      catch(error){if(error.name!=="InvalidStateError")this.reportError(error);}
    }
    this.soundSources.clear();
  }

  toNumber(value) {
    if(typeof value==="number")return Number.isFinite(value)?value:0;
    if(typeof value==="boolean")return value?1:0;
    const parsed=Number(String(value??"").trim());
    return Number.isFinite(parsed)?parsed:0;
  }

  toBoolean(value) {
    if(typeof value==="boolean")return value;
    if(typeof value==="number")return value!==0;
    const text=String(value??"").trim().toLowerCase();
    return text!==""&&text!=="0"&&text!=="false";
  }

  compareEquals(first,second) {
    if(typeof first==="boolean"||typeof second==="boolean")return this.toBoolean(first)===this.toBoolean(second);
    const firstNumber=Number(String(first??"").trim());
    const secondNumber=Number(String(second??"").trim());
    if(String(first??"").trim()!==""&&String(second??"").trim()!==""&&Number.isFinite(firstNumber)&&Number.isFinite(secondNumber))return firstNumber===secondNumber;
    return String(first??"").toLowerCase()===String(second??"").toLowerCase();
  }

  compareValues(first,second) {
    const firstText=String(first??"").trim();
    const secondText=String(second??"").trim();
    const firstNumber=Number(firstText),secondNumber=Number(secondText);
    if(firstText!==""&&secondText!==""&&Number.isFinite(firstNumber)&&Number.isFinite(secondNumber))return firstNumber-secondNumber;
    return firstText.toLowerCase().localeCompare(secondText.toLowerCase());
  }

  clamp(value,minimum,maximum) {
    return Math.max(minimum,Math.min(maximum,value));
  }

  getCostumeImage(target,costumeIndex=target.costumeIndex) {
    const costume=target.costumes[costumeIndex];
    return costume?this.imageAssets.get(costume.md5ext)||null:null;
  }

  getTransform(target) {
    return {
      centerX:(target.x+240)*STAGE_SCALE,
      centerY:(180-target.y)*STAGE_SCALE,
      scale:target.size/100,
      angle:(90-target.direction)*Math.PI/180
    };
  }

  getSpriteBounds(target) {
    const image=this.getCostumeImage(target);
    const costume=target.costumes[target.costumeIndex];
    if(!image||!costume)return null;
    const transform=this.getTransform(target);
    const points=[
      [-costume.rotationCenterX,-costume.rotationCenterY],
      [image.width-costume.rotationCenterX,-costume.rotationCenterY],
      [-costume.rotationCenterX,image.height-costume.rotationCenterY],
      [image.width-costume.rotationCenterX,image.height-costume.rotationCenterY]
    ].map(([x,y])=>{
      const scaledX=x*transform.scale,scaledY=y*transform.scale;
      return {
        x:transform.centerX+scaledX*Math.cos(transform.angle)-scaledY*Math.sin(transform.angle),
        y:transform.centerY+scaledX*Math.sin(transform.angle)+scaledY*Math.cos(transform.angle)
      };
    });
    return {
      left:Math.min(...points.map(point=>point.x)),
      right:Math.max(...points.map(point=>point.x)),
      top:Math.min(...points.map(point=>point.y)),
      bottom:Math.max(...points.map(point=>point.y))
    };
  }

  getImagePixels(image) {
    if(this.imagePixelCache.has(image))return this.imagePixelCache.get(image);
    const surface=document.createElement("canvas");
    surface.width=image.width;
    surface.height=image.height;
    const surfaceContext=surface.getContext("2d",{willReadFrequently:true});
    surfaceContext.drawImage(image,0,0);
    const pixels=surfaceContext.getImageData(0,0,image.width,image.height);
    this.imagePixelCache.set(image,pixels);
    return pixels;
  }

  getLocalPixel(target,stageX,stageY) {
    const image=this.getCostumeImage(target);
    const costume=target.costumes[target.costumeIndex];
    if(!image||!costume||!target.visible||target.suppressed)return null;
    const transform=this.getTransform(target);
    const deltaX=stageX-transform.centerX;
    const deltaY=stageY-transform.centerY;
    const cosine=Math.cos(transform.angle),sine=Math.sin(transform.angle);
    const localX=(cosine*deltaX+sine*deltaY)/Math.max(0.0001,transform.scale)+costume.rotationCenterX;
    const localY=(-sine*deltaX+cosine*deltaY)/Math.max(0.0001,transform.scale)+costume.rotationCenterY;
    const pixelX=Math.floor(localX),pixelY=Math.floor(localY);
    if(pixelX<0||pixelX>=image.width||pixelY<0||pixelY>=image.height)return null;
    return {image,pixelX,pixelY};
  }

  isSpriteOpaqueAt(target,stageX,stageY) {
    const point=this.getLocalPixel(target,stageX,stageY);
    if(!point)return false;
    const pixels=this.getImagePixels(point.image);
    const offset=(point.pixelY*pixels.width+point.pixelX)*4;
    return pixels.data[offset+3]>16;
  }

  hitTest(point) {
    const ordered=this.targets.filter(target=>!target.isStage&&!target.suppressed&&target.visible).sort((a,b)=>b.layer-a.layer);
    for(const target of ordered) {
      if(this.isSpriteOpaqueAt(target,point.x,point.y))return target;
    }
    return null;
  }

  isTouchingObject(target,objectName) {
    const name=String(objectName??"");
    if(name==="_mouse_")return this.isSpriteOpaqueAt(target,(this.mouseX+240)*STAGE_SCALE,(180-this.mouseY)*STAGE_SCALE);
    if(name==="_edge_") {
      const bounds=this.getSpriteBounds(target);
      return Boolean(bounds&&(bounds.left<0||bounds.top<0||bounds.right>STAGE_WIDTH||bounds.bottom>STAGE_HEIGHT));
    }
    const other=this.targetByName.get(name);
    if(!other||other.suppressed||!target.visible||!other.visible)return false;
    const first=this.getSpriteBounds(target),second=this.getSpriteBounds(other);
    return Boolean(first&&second&&first.left<second.right&&first.right>second.left&&first.top<second.bottom&&first.bottom>second.top);
  }

  getUnderlayPixels(target) {
    const cached=this.collisionCache.get(target.name);
    if(cached&&cached.version===this.renderVersion)return cached.pixels;
    const context=this.collisionContext;
    const stage=this.targets.find(item=>item.isStage);
    const backdrop=this.getCostumeImage(stage);
    context.save();
    context.setTransform(1,0,0,1,0,0);
    context.globalAlpha=1;
    context.clearRect(0,0,STAGE_WIDTH,STAGE_HEIGHT);
    if(backdrop)context.drawImage(backdrop,0,0,STAGE_WIDTH,STAGE_HEIGHT);
    for(const stamp of this.stamps) {
      this.drawSpriteState(stamp.target,stamp.costumeIndex,stamp.x,stamp.y,stamp.size,stamp.direction,stamp.ghost,context);
    }
    const ordered=this.targets.filter(item=>!item.isStage&&item!==target&&!item.suppressed).sort((a,b)=>a.layer-b.layer);
    for(const other of ordered)this.drawSprite(other,context);
    context.restore();
    const pixels=context.getImageData(0,0,STAGE_WIDTH,STAGE_HEIGHT);
    this.collisionCache.set(target.name,{version:this.renderVersion,pixels});
    return pixels;
  }

  isTouchingColor(target,color) {
    if(!target.visible)return false;
    const expected=this.parseColor(color);
    const image=this.getCostumeImage(target);
    const costume=target.costumes[target.costumeIndex];
    if(!expected||!image||!costume)return false;
    const underlay=this.getUnderlayPixels(target).data;
    const spritePixels=this.getImagePixels(image);
    const transform=this.getTransform(target);
    const cosine=Math.cos(transform.angle),sine=Math.sin(transform.angle);
    const scale=transform.scale;
    for(let sourceY=0;sourceY<image.height;sourceY++) {
      for(let sourceX=0;sourceX<image.width;sourceX++) {
        const sourceOffset=(sourceY*spritePixels.width+sourceX)*4;
        if(spritePixels.data[sourceOffset+3]<=16)continue;
        const localX=(sourceX-costume.rotationCenterX)*scale;
        const localY=(sourceY-costume.rotationCenterY)*scale;
        const worldX=Math.floor(transform.centerX+localX*cosine-localY*sine);
        const worldY=Math.floor(transform.centerY+localX*sine+localY*cosine);
        if(worldX<0||worldY<0||worldX>=STAGE_WIDTH||worldY>=STAGE_HEIGHT)continue;
        const underlayOffset=(worldY*STAGE_WIDTH+worldX)*4;
        if(Math.abs(underlay[underlayOffset]-expected[0])<16&&Math.abs(underlay[underlayOffset+1]-expected[1])<16&&Math.abs(underlay[underlayOffset+2]-expected[2])<16)return true;
      }
    }
    return false;
  }
  parseColor(value) {
    const text=String(value??"").trim();
    const match=/^#([0-9a-f]{6})$/i.exec(text);
    if(!match)return null;
    return [
      parseInt(match[1].slice(0,2),16),
      parseInt(match[1].slice(2,4),16),
      parseInt(match[1].slice(4,6),16)
    ];
  }

  isKeyPressed(key) {
    const normalized=this.normalizeKey(key);
    if(normalized==="any")return this.keysDown.size>0;
    return this.keysDown.has(normalized);
  }

  stampSprite(target) {
    this.stamps.push({
      target,
      costumeIndex:target.costumeIndex,
      x:target.x,
      y:target.y,
      size:target.size,
      direction:target.direction,
      ghost:target.effects.ghost||0
    });
  }

  drawSpriteState(target,costumeIndex,x,y,size,direction,ghost,drawingContext=this.context) {
    const image=this.getCostumeImage(target,costumeIndex);
    const costume=target.costumes[costumeIndex];
    if(!image||!costume)return;
    const centerX=(x+240)*STAGE_SCALE;
    const centerY=(180-y)*STAGE_SCALE;
    const angle=(90-direction)*Math.PI/180;
    const context=drawingContext;
    context.save();
    context.translate(centerX,centerY);
    context.rotate(angle);
    context.scale(size/100,size/100);
    context.globalAlpha*=1-this.clamp(ghost,0,100)/100;
    context.drawImage(image,-costume.rotationCenterX,-costume.rotationCenterY);
    context.restore();
  }

  drawSprite(target,drawingContext=this.context) {
    if(!target.visible||target.suppressed)return;
    this.drawSpriteState(target,target.costumeIndex,target.x,target.y,target.size,target.direction,target.effects.ghost||0,drawingContext);
  }

  drawSpeechBubble(target) {
    if(!target.visible||!target.sayText)return;
    if(target.sayUntil&&performance.now()>target.sayUntil){target.sayText="";target.sayUntil=0;return;}
    const bounds=this.getSpriteBounds(target);
    if(!bounds)return;
    const context=this.context;
    const words=String(target.sayText).split(" ");
    const lines=[];
    let line="";
    for(const word of words) {
      const candidate=line?line+" "+word:word;
      if(candidate.length>28&&line){lines.push(line);line=word;}else line=candidate;
    }
    if(line)lines.push(line);
    const lineHeight=22;
    context.font="16px Arial, sans-serif";
    const width=Math.min(360,Math.max(70,...lines.map(value=>context.measureText(value).width))+24);
    const height=lines.length*lineHeight+20;
    const left=this.clamp((bounds.left+bounds.right-width)/2,4,STAGE_WIDTH-width-4);
    const top=Math.max(4,bounds.top-height-10);
    context.save();
    context.fillStyle="#ffffff";
    context.strokeStyle="#444444";
    context.lineWidth=2;
    context.beginPath();
    context.roundRect(left,top,width,height,12);
    context.fill();
    context.stroke();
    context.fillStyle="#222222";
    context.font="16px Arial, sans-serif";
    context.textAlign="center";
    context.textBaseline="middle";
    lines.forEach((value,index)=>context.fillText(value,left+width/2,top+12+index*lineHeight+lineHeight/2));
    context.restore();
  }

  drawMonitors() {
    for(const monitor of this.monitors.values()) {
      if(!monitor.visible)continue;
      const listId=monitor.id;
      if(monitor.mode==="list")this.drawListMonitor(monitor,this.lists.get(listId)||[]);
    }
  }

  drawListMonitor(monitor,values) {
    const context=this.context;
    const left=monitor.x*STAGE_SCALE,top=monitor.y*STAGE_SCALE;
    const width=Math.max(80,monitor.width*STAGE_SCALE),height=Math.max(56,monitor.height*STAGE_SCALE);
    context.save();
    context.fillStyle="rgba(245,245,245,.96)";
    context.strokeStyle="#777777";
    context.lineWidth=2;
    context.fillRect(left,top,width,height);
    context.strokeRect(left,top,width,height);
    context.fillStyle="#333333";
    context.font="14px Arial";
    context.textAlign="left";
    context.fillText(monitor.params?.LIST||"List",left+8,top+18);
    const rowHeight=18,maxRows=Math.max(0,Math.floor((height-24)/rowHeight));
    for(let index=0;index<Math.min(values.length,maxRows);index++) {
      const y=top+24+index*rowHeight;
      context.fillStyle=index%2===0?"#ffffff":"#e9e9e9";
      context.fillRect(left+2,y,width-4,rowHeight);
      context.fillStyle="#333333";
      context.fillText(String(index+1),left+7,y+13);
      context.fillText(String(values[index]).slice(0,40),left+32,y+13);
    }
    context.restore();
  }

  render() {
    const context=this.context;
    const stage=this.targets.find(target=>target.isStage);
    const backdrop=this.getCostumeImage(stage);
    context.save();
    context.setTransform(1,0,0,1,0,0);
    context.globalAlpha=1;
    context.clearRect(0,0,STAGE_WIDTH,STAGE_HEIGHT);
    context.fillStyle="#ffffff";
    context.fillRect(0,0,STAGE_WIDTH,STAGE_HEIGHT);
    if(backdrop)context.drawImage(backdrop,0,0,STAGE_WIDTH,STAGE_HEIGHT);
    for(const stamp of this.stamps) {
      this.drawSpriteState(stamp.target,stamp.costumeIndex,stamp.x,stamp.y,stamp.size,stamp.direction,stamp.ghost);
    }
    const ordered=this.targets.filter(target=>!target.isStage&&!target.suppressed).sort((a,b)=>a.layer-b.layer);
    for(const target of ordered)this.drawSprite(target);
    for(const target of ordered)this.drawSpeechBubble(target);
    this.drawMonitors();
    context.restore();
    this.renderVersion+=1;
  }
}