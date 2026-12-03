import * as THREE from './vendor/three.module.min.js';
import {buildStreet} from './street-model.js?v=20261202-koenji';
import {buildAtmosphere,makeScan} from './night-atmosphere.js?v=20261202-koenji';
import {buildPeople} from './night-people.js?v=20261201-realmotion';
import {makeNightSound} from './night-sound.js?v=20261127-last-load-final';
import {makeFirstPerson} from './first-person.js?v=20261201-realmotion';
import {makeNightFilm,makeLaundryEnvironment} from './night-film.js?v=20261202-midnight';
import {makeNightTales} from './night-tales.js?v=20261202-koenji';
import {makeNightAvatars} from './night-avatars.js?v=20261203-walk-safe';
import {makeWeatherShift} from './weather-shift.js?v=20261127-last-load-final';

const stage=document.querySelector('#night-walkthrough');
const surface=document.querySelector('#night-lens');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');

try {
  const renderer=new THREE.WebGLRenderer({canvas:surface,antialias:false,powerPreference:'high-performance'});
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.03;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  mount(renderer);
} catch(error) {
  stage.hidden=true;
  console.warn('The illustrated entrance is available while the 3D view is unavailable.',error);
}

function mount(renderer) {
  const find=id=>document.getElementById(id);
  const scene=new THREE.Scene();
  const environment=makeLaundryEnvironment(THREE,renderer);
  scene.environment=environment.texture;
  scene.environmentIntensity=.25;
  const camera=new THREE.PerspectiveCamera(54,1,.055,104);
  const street=buildStreet(THREE,scene);
  const scale=ROOM_SCALE;
  const world=(x,y)=>({x:(x-WORLD.w/2)*scale.x,z:-3.9+y*scale.z});
  const planPoint=(x,z)=>({x:x/scale.x+WORLD.w/2,y:(z+3.9)/scale.z});
  const fixtureHeight={washer:1.27,dryer:2.04,table:.947,cart:1.04,bench:1.06,room:3.21,vending:2.15};
  const safeVisualStep=(fromX,fromZ,toX,toZ)=>!patronFixtureHit(planPoint(fromX,fromZ),planPoint(toX,toZ));
  const safeLimbStep=(fromX,fromZ,toX,toZ,clearance,minimumY=0)=>{
    const from=planPoint(fromX,fromZ),to=planPoint(toX,toZ);
    const padding=clearance/Math.min(scale.x,scale.z);
    return !obstacles.some(rect=>minimumY<=(fixtureHeight[rect.kind]??1.15)&&fixtureSweepHits(from,to,rect,padding));
  };
  const room=LaundryModel.buildLaundry(THREE,scene,{
    width:WORLD.w,height:WORLD.h,obstacles,machines:laundryMachines,zones,world,scale
  });
  const people=buildPeople(THREE,scene,occupants,world);
  for(const {actor} of people.actors.values()){
    actor.traverse(mesh=>{if(mesh.isMesh&&!mesh.material.transparent)mesh.castShadow=true;});
  }
  const atmosphere=buildAtmosphere(THREE,scene);
  const film=makeNightFilm(THREE,renderer);
  const avatars=makeNightAvatars(scene,people,occupants,world,{safeVisualStep,safeLimbStep});
  const entryButton=find('walk-door');
  entryButton.disabled=true;
  entryButton.setAttribute('aria-busy','true');
  entryButton.textContent='Opening…';
  avatars.load().then(()=>{
    surface.dataset.peopleReady=String(avatars.count);
  }).catch(error=>{
    console.warn('The detailed characters could not finish loading.',error);
    surface.dataset.peopleReady='fallback';
  }).finally(()=>{
    entryButton.disabled=false;
    entryButton.removeAttribute('aria-busy');
    entryButton.textContent='Push the door';
  });
  for(const fixture of room.group.children) {
    if(fixture.userData.obstacleIndex==null)continue;
    fixture.traverse(child=>{if(child.isMesh && !child.material.transparent)child.castShadow=true;});
  }
  const audio=makeNightSound();
  const controller=makeFirstPerson({
    THREE,canvas:surface,world,width:WORLD.w,height:WORLD.h,obstacles:()=>obstacles.map(fixtureCollisionRect),occupants,
    onStep:()=>audio.step(),
    onMove:({distance})=>{
      walked+=distance;
      if(walked>1.6)find('night-walk-hint').classList.add('quiet');
      releaseFollow();
    }
  });
  const visitor={id:'visitor',name:'visitor',active:false,x:510,y:450,talkingTo:null};
  window.laundryVisitor=visitor;
  const entry=find('opening');
  const planLink=find('watch-plan');
  const soundButton=find('night-audio');
  const soundSlot=roomPage.querySelector('.shop-time');
  const menu=find('night-room-menu');
  const menuButton=find('night-menu-toggle');
  const follow=find('watch-attendant');
  const scanButton=find('watch-scan');
  const doorway=new THREE.Vector3(street.doorPivot.position.x+.84,1.64,3.58);
  const look=new THREE.Vector3();
  const desiredPosition=new THREE.Vector3();
  const desiredLook=new THREE.Vector3();
  const transitionFrom=new THREE.Vector3();
  const ray=new THREE.Raycaster();
  const vector=new THREE.Vector3();
  const aim=new THREE.Vector3();
  const hitPoint=new THREE.Vector3();
  const followAim=new THREE.Vector3();
  const pointerNdc=new THREE.Vector2();
  let mode='street',visible=true,audioOn=false,scanning=false,scan=null;
  let studioReturn=false,picked=null,dragging=null,joystick=null;
  let turn=-.32,orbit=turn,raised=2.05,range=1,manual=false;
  let turnFrom=0,motionStart=0,motionDuration=0,openAngle=0;
  let last=0,lastLabels=0,lastTarget=0,lampLast,neonLast,walked=0,target=null;
  let ending=false;
  let departing=false;
  let scanAngle=.6,scanHeight=9;
  const weather=makeWeatherShift({});
  let shift=weather.capture('rainy');
  let nextGuest=Infinity,attempts=0,arrived=0,turnedAway=0,departed=0,admission=true;
  let questStep='find',questHint='Look for the amber claim ticket beside the night book.';
  const smooth=k=>k*k*k*(k*(k*6-15)+10);
  const easing=(value,a,b)=>smooth(Math.min(1,Math.max(0,(value-a)/(b-a))));
  const angleGap=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));

  const tales=makeNightTales({
    host:stage,
    getMind:id=>minds.get(id),
    getMachine:index=>laundryMachines.get(index),
    onOpen:()=>{
      closeMenu();
      unlock();
      controller.setEnabled(false);
      find('night-interact').hidden=true;
    },
    onClose:()=>{
      if(visitor.talkingTo){
        camera.getWorldDirection(vector);
        controller.setLook(Math.atan2(-vector.x,-vector.z),Math.asin(vector.y));
      }
      visitor.talkingTo=null;
      updateControl();
      surface.focus({preventScroll:true});
    },
    onChange:state=>{
      room.setStoryState?.(state);
      updatePocket(state);
    },
    onQuest:(state,step,hint)=>{
      questStep=step;
      questHint=hint;
      room.setStoryState?.(state);
      updatePocket(tales.state);
      updateShiftText();
    },
    getWeather:weatherForBook,
    onRestart:restartShift,
    onDecision:value=>setAdmission(value==='open'),
    onSound:kind=>audio.touch(kind),
    onLayouts:openStudio,
    onFollow:focusPerson
  });
  const actions={
    'order-peg':'Take the amber claim ticket',
    'blue-sock':'Pick up the blue sock',
    'sock-line':'Look at the lost-and-found line',
    'night-book':'Read the night book',
    'table-lamp':'Switch the table lamp',
    'coin-tray':'Look in the coin dish',
    'umbrella-rack':'Read the umbrella tag',
    'soap-dispenser':'Look at the soap dispenser'
  };
  const roomTargets=(room.interactables || []).map(item=>({
    ...item,label:actions[item.id]||item.label,kind:item.kind||'prop',radius:Math.max(item.radius||1.4,1.65)
  }));
  for(const machine of laundryMachines.values()) {
    const point=world(machine.rect.x+machine.rect.w/2,machine.rect.y+machine.rect.h/2);
    const front=machine.rect.kind==='washer'?1:-1;
    point.x+=front*machine.rect.w*scale.x*.51;
    roomTargets.push({
      id:`machine-${machine.index}`,label:`Check ${machine.rect.label}`,
      machineIndex:machine.index,obstacleIndex:machine.index,kind:'machine',radius:1.75,
      position:new THREE.Vector3(point.x,1.21,point.z)
    });
  }
  roomTargets.push({
    id:'front-door',label:'Step into the rain',kind:'door',radius:1.8,
    position:new THREE.Vector3(doorway.x,1.45,5.25)
  });
  // Picking uses the same fixture footprints as navigation. Render meshes can
  // have thousands of triangles, and skinned vertices change on every frame.
  const interactionBlockers=obstacles.map((fixture,index)=>{
    const hull=fixtureCollisionRect(fixture);
    const a=world(hull.x,hull.y),b=world(hull.x+hull.w,hull.y+hull.h);
    return {index,box:new THREE.Box3(new THREE.Vector3(a.x,0,a.z),new THREE.Vector3(b.x,fixtureHeight[fixture.kind]??1.15,b.z))};
  });
  const personTargets=new Map();
  function getPersonTarget(person){
    let item=personTargets.get(person.id);
    if(!item){
      item={id:`person-${person.id}`,label:`Talk to ${person.id==='attendant'?'the attendant':person.name.replace(' folding','')}`,
        kind:'person',personId:person.id,position:new THREE.Vector3(),radius:1.96};
      personTargets.set(person.id,item);
    }
    const point=world(person.x,person.y);
    item.position.set(point.x,1.43,point.z);
    return item;
  }

  function setText(node,value) {
    if(node.textContent!==value)node.textContent=value;
  }
  function updatePocket(state) {
    const contents=[];
    if(state.sockFound&&!state.sockReturned)contents.push('blue sock');
    if(['match','return'].includes(questStep))contents.push('claim ticket 47');
    const pocket=find('night-pocket');
    pocket.hidden=!contents.length;
    setText(pocket,contents.length?`In your pocket: ${contents.join(' and ')}`:'');
  }
  function weatherForBook() {
    const {weather:record,policy}=shift;
    const date=record.validAt;
    const prefix=record.mode==='current'?'Current Tokyo weather estimate':record.hypothetical?'Dry comparison':'Rainy story setting';
    let when='';
    if(record.mode==='current'&&date&&!Number.isNaN(new Date(date).getTime())){
      when=` · ${new Intl.DateTimeFormat('en',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Tokyo',timeZoneName:'short'}).format(new Date(date))}`;
    }
    return {shortLabel:prefix,label:`${prefix}${when}. ${record.rainRateMmH.toFixed(1)} mm/h, ${Math.round(record.temperatureC)}°C.`,arrived,turnedAway,departed,
      liveAvailable:weather.snapshot.weather.mode==='current',
      source:record.sourceUrl?{url:record.sourceUrl,name:'Weather data by Open-Meteo'}:null,
      interval:Math.round(policy.arrivalIntervalSeconds),linger:Math.round(policy.lingerSeconds)};
  }
  function applyWeather() {
    atmosphere.setRain?.(shift.weather.rainRateMmH);
    audio.setRain?.(shift.weather.rainRateMmH);
  }
  function setAdmission(open) {
    admission=open;
    street.setAdmission?.(open);
    stage.dataset.admission=open?'open':'closed';
  }
  function updateShiftText() {
    setText(find('night-goal'),questHint);
    find('watch-pink').hidden=!['return','decide'].includes(questStep);
    stage.dataset.quest=questStep;
    stage.dataset.arrivals=String(arrived);
    stage.dataset.turnedAway=String(turnedAway);
    stage.dataset.departed=String(departed);
    stage.dataset.weather=shift.weather.hypothetical?'dry':shift.weather.mode;
  }
  function resetShiftClock(start) {
    attempts=arrived=turnedAway=departed=0;
    nextGuest=start?elapsed+shift.policy.arrivalIntervalSeconds*450:Infinity;
    setAdmission(true);
    tales.lastLoad.restart();
  }
  function restartShift(scenario) {
    shift=weather.capture(scenario==='rain'?'rainy':scenario==='dry'?'dry':'latest',shift.weather);
    applyWeather();
    find('reset').click();
    controller.setPose(doorway,-.30,-.08);
    picked=null;
  }
  function shiftTick() {
    if(nextGuest===Infinity)return;
    const gone=removeDepartedShiftGuests();
    if(gone){departed+=gone;updateShiftText();}
    if(elapsed<nextGuest)return;
    const guestNumber=attempts+1;
    if(admission&&!admitShiftGuest(guestNumber,shift.policy.lingerSeconds*1000)){
      nextGuest=elapsed+5000;
      return;
    }
    attempts++;
    if(admission){
      arrived++;
      if(visible&&mode==='shop')audio.door();
    }else turnedAway++;
    nextGuest=elapsed+shift.policy.arrivalIntervalSeconds*1000;
    updateShiftText();
  }
  function unlock() {
    if(document.pointerLockElement===surface)document.exitPointerLock?.();
  }
  function canWalk() {
    return mode==='shop' && visible && !scanning && !tales.active && menu.hidden && !departing;
  }
  function updateControl() {
    const active=canWalk();
    if(controller.enabled!==active)controller.setEnabled(active);
    visitor.active=visible && mode==='shop' && !scanning;
    find('night-thumbstick').hidden=!active;
    find('night-crosshair').hidden=!active;
    if(!active){
      find('night-interact').hidden=true;
      joystick=null;
      find('night-thumbstick').querySelector('.thumbstick-knob').style.transform='';
    }
  }
  function size() {
    if(!stage.clientWidth || !stage.clientHeight)return;
    const width=stage.clientWidth,height=stage.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio,width<780?1.2:1.35));
    renderer.setSize(width,height,false);
    camera.aspect=width/height;
    camera.fov=mode==='shop'?(camera.aspect<.77?73:62):(camera.aspect<.77?65:45);
    camera.updateProjectionMatrix();
    if(mode==='shop')setText(find('lens-help'),width<760?'Drag to look':'WASD to walk - drag to look');
  }
  new ResizeObserver(size).observe(stage);

  function closeMenu() {
    menu.hidden=true;
    menuButton.setAttribute('aria-expanded','false');
    updateControl();
  }
  function toggleMenu() {
    if(tales.active||departing)return;
    menu.hidden=!menu.hidden;
    menuButton.setAttribute('aria-expanded',String(!menu.hidden));
    if(!menu.hidden)unlock();
    updateControl();
  }
  function announce(next) {
    mode=next;
    stage.dataset.place=next;
    find('street-caption').hidden=next!=='street';
    find('shop-caption').hidden=next!=='shop';
    find('night-viewpoint').hidden=next!=='shop';
    find('night-walk-hint').hidden=next!=='shop';
    menuButton.hidden=next!=='street' && next!=='shop';
    setText(find('lens-help'),next==='shop'?'WASD to walk - drag to look':'Drag to turn the street');
    surface.setAttribute('aria-label',next==='shop'
      ? 'Walk through the laundromat with W A S D or the arrow keys. Drag to look, press E or tap to interact.'
      : 'Laundromat in the rain. Drag or use the arrow keys to turn around the building.');
    scanButton.disabled=next==='entering'||next==='leaving';
    for(const id of ['watch-attendant','watch-place','watch-bench','watch-pink','watch-dryer','watch-layouts','watch-plan','night-mouse-look','walk-out'])find(id).disabled=next!=='shop';
    updateControl();
    size();
  }
  function showStage(on) {
    visible=on;
    stage.hidden=!on;
    roomPage.classList.toggle('walkthrough-underlay',on);
    roomPage.inert=on;
    document.body.classList.toggle('in-walkthrough',on);
    if(on) {
      stage.after(soundButton);
      window.scrollTo({top:0,behavior:'instant'});
      size();
    } else {
      unlock();
      if(document.fullscreenElement===stage)document.exitFullscreen?.().catch(()=>{});
    }
    updateControl();
  }
  function outsideCamera(angle,position,targetPoint) {
    const front=Math.cos(angle);
    const radiusZ=19.4*range*(camera.aspect<.76 && front>0?1+.49*front:1);
    position.set(Math.sin(angle)*Math.min(22.6,22*range),2.55+raised,front*radiusZ+.65);
    targetPoint.set(0,1.7,.65);
  }
  function startTransition(inside) {
    if(mode!==(inside?'street':'shop'))return;
    tales.close();
    closeMenu();
    unlock();
    setScan(false);
    dragging=null;
    turnFrom=orbit;
    transitionFrom.copy(camera.position);
    motionStart=performance.now();
    motionDuration=reduced.matches?0:inside?(Math.abs(angleGap(orbit,0))>.35?2420:1990):1520;
    if(inside)picked=null;
    else {
      audio.door();
      audio.scene('street');
    }
    announce(inside?'entering':'leaving');
    if(!motionDuration)finishTransition(inside);
  }
  function finishTransition(inside) {
    roomPage.hidden=!inside;
    audio.scene(inside?'shop':'street');
    if(inside) {
      openAngle=0;
      controller.setPose(doorway,-.30,-.08);
      camera.position.copy(controller.position);
      look.copy(controller.getLookDirection()).multiplyScalar(5).add(camera.position);
      if(nextGuest===Infinity)resetShiftClock(true);
    } else {
      turn=orbit=0;
      manual=true;
      outsideCamera(0,camera.position,look);
      setText(find('walk-door'),'Back inside');
      setText(find('street-story'),window.laundromatHandover
        ? 'A note on the window waits for the morning shift.'
        : laundryMachines.get(10)?.fault?'Through the rain, one dryer light stays red.'
          :'Dryer 03 is turning again. The rain hasn’t let up.');
    }
    announce(inside?'shop':'street');
    if(inside)surface.focus({preventScroll:true});
    else find('walk-door').focus({preventScroll:true});
  }
  function travelThroughDoor(progress,inside) {
    const outside=new THREE.Vector3(),aimed=new THREE.Vector3();
    const hall=new THREE.Vector3(doorway.x,1.65,12.4);
    const threshold=new THREE.Vector3(doorway.x,1.65,6.1);
    const inward=new THREE.Vector3(doorway.x,1.64,4.44);
    if(inside) {
      outsideCamera(turnFrom+angleGap(turnFrom,0)*easing(progress,0,.31),outside,aimed);
      desiredPosition.copy(outside).lerp(hall,easing(progress,.17,.49));
      desiredPosition.lerp(threshold,easing(progress,.37,.72));
      desiredPosition.lerp(inward,easing(progress,.65,1));
      desiredPosition.lerp(doorway,easing(progress,.81,1));
      desiredLook.copy(aimed).lerp(new THREE.Vector3(doorway.x,1.5,1.5),easing(progress,.08,.42));
      openAngle=1.34*easing(progress,.54,.76);
      if(progress>.56 && roomPage.hidden) {
        audio.door();
        roomPage.hidden=false;
      }
      if(progress>.74)audio.scene('shop');
    } else {
      outsideCamera(0,outside,aimed);
      desiredPosition.copy(transitionFrom).lerp(inward,easing(progress,0,.38));
      desiredPosition.lerp(threshold,easing(progress,.24,.55));
      desiredPosition.lerp(outside,easing(progress,.46,1));
      desiredLook.set(doorway.x,1.64,8).lerp(aimed,easing(progress,.40,.7));
      openAngle=1.34*easing(progress,.1,.3)*(1-easing(progress,.62,.88));
    }
    camera.position.copy(desiredPosition);
    look.copy(desiredLook);
  }
  function setScan(on) {
    if(on===scanning)return;
    closeMenu();
    unlock();
    scanning=on;
    if(on && !scan) {
      scan=makeScan(THREE,[room.group,street.shell]);
      scene.add(scan);
    }
    if(scan)scan.visible=on;
    scene.background.set(on?'#060f1b':'#0b1524');
    street.group.visible=room.group.visible=people.group.visible=!on;
    scanButton.setAttribute('aria-pressed',String(on));
    setText(scanButton,on?'Back to the scene':'Point cloud');
    stage.dataset.scan=String(on);
    find('scan-caption').hidden=!on;
    updateControl();
    if(on){scanAngle=.6;scanHeight=9;}
  }

  function focusPerson(id) {
    if(mode!=='shop')return;
    setScan(false);
    closeMenu();
    picked=people.actors.get(id)?.person || null;
    follow.setAttribute('aria-pressed',String(id==='attendant'));
    document.querySelector(`#attention-register [data-person="${id}"]`)?.click();
  }
  function openPlan() {
    if(mode!=='shop')return;
    closeMenu();
    tales.close();
    setScan(false);
    showStage(false);
    soundSlot.append(soundButton);
    roomPage.hidden=false;
    find('return-to-walkthrough').hidden=false;
    find('plan-view').click();
    resize();
    updateNotebook(true);
    find('room-title').focus({preventScroll:true});
  }
  function openStudio() {
    if(mode!=='shop')return;
    closeMenu();
    tales.close();
    setScan(false);
    window.openLayoutStudio();
  }
  function updateLabels() {
    surface.dataset.peopleReady=avatars.ready?String(avatars.count):surface.dataset.peopleReady||'loading';
    surface.dataset.peopleVariants=String(avatars.variants);
    for(const id of personTargets.keys())if(!minds.has(id))personTargets.delete(id);
    const rendering=film.getStats?.();
    if(rendering){
      surface.dataset.quality=film.getQuality();
      if(Number.isFinite(rendering.estimatedFrameMs))surface.dataset.frameMs=rendering.estimatedFrameMs.toFixed(1);
    }
    const attendant=minds.get('attendant'),dryer=laundryMachines.get(10);
    const found=attendant?.landmarks.get('machine-10')?.status==='needs repair';
    const text=!dryer?.fault?'Dryer 03 is turning again.'
      :attendant?.phase==='servicing' && attendant.machine==='machine-10'?'A rattle from Dryer 03. The attendant is working on it.'
        :found?'The attendant found the quiet drum.':'One quiet drum among the others.';
    setText(find('walker-repair'),text);
    find('walker-repair').classList.toggle('quiet',walked>2);
    setText(find('night-viewpoint'),picked?`Watching ${picked.id==='attendant'?'the attendant':picked.name}`:'11:47');
    const note=find('shift-plan-note');
    find('walker-shift').hidden=note.hidden;
    if(!note.hidden)setText(find('walker-shift'),note.textContent);
    surface.dataset.playerX=controller.position.x.toFixed(3);
    surface.dataset.playerZ=controller.position.z.toFixed(3);
    surface.dataset.playerYaw=controller.yaw.toFixed(3);
  }

  function currentTarget(pointer=null,stable=false,preferred=null) {
    if(pointer){
      const rect=surface.getBoundingClientRect();
      pointerNdc.set((pointer.clientX-rect.left)/rect.width*2-1,1-(pointer.clientY-rect.top)/rect.height*2);
      ray.setFromCamera(pointerNdc,camera);
      aim.copy(ray.ray.direction);
    }else camera.getWorldDirection(aim);
    const storyState=tales.state;
    let nearest=null,bestScore=Infinity;
    function consider(item) {
      vector.subVectors(item.position,camera.position);
      const distance=vector.length();
      const held=stable&&target?.id===item.id;
      if(distance>item.radius+(held ? .10 : 0)||distance<.08)return;
      const alignment=aim.dot(vector.normalize());
      if(alignment<(pointer ? .91 : held ? .78 : .82))return;
      const questTarget=(questStep==='find'&&item.id==='order-peg')||
        (questStep==='match'&&item.machineIndex===10)||(questStep==='return'&&item.personId==='window');
      const score=distance+(1-alignment)*(pointer?14:8)+(item.kind==='machine'?.3:0)-(questTarget&&alignment>.92?.64:0)-(held?.14:0);
      if(score>=bestScore)return;
      ray.set(camera.position,vector);
      const clearance=Math.max(.04,distance-.18);
      for(const blocker of interactionBlockers){
        if(blocker.index===item.obstacleIndex||blocker.box.containsPoint(camera.position))continue;
        if(ray.ray.intersectBox(blocker.box,hitPoint)&&hitPoint.distanceToSquared(camera.position)<clearance*clearance)return;
      }
      nearest=item;
      bestScore=score;
    }
    if(preferred){
      const person=preferred.personId?minds.get(preferred.personId)?.person:null;
      if(person)consider(getPersonTarget(person));
      else if(!preferred.personId&&(preferred.id!=='blue-sock'||!storyState.sockFound))consider(preferred);
      if(nearest)return nearest;
    }
    for(const item of roomTargets)if(item.id!=='blue-sock'||!storyState.sockFound)consider(item);
    for(const person of occupants)consider(getPersonTarget(person));
    return nearest;
  }
  function refreshTarget(now) {
    if(!canWalk())return;
    if(now-lastTarget<34)return;
    lastTarget=now;
    const next=currentTarget(null,true);
    if(next?.id!==target?.id||find('night-interact').hidden===Boolean(next)) {
      find('night-interact').hidden=!next;
      find('night-crosshair').classList.toggle('available',Boolean(next));
      surface.dataset.nearby=next?.id||'';
    }
    target=next;
    if(target)setText(find('night-interact').querySelector('span'),
      target.id==='sock-line'&&tales.state.sockFound&&!tales.state.sockReturned?'Clip the matching sock':
        target.id==='order-peg'&&questStep!=='find'?'Look at the claim clip':
        target.machineIndex===10&&questStep==='match'?'Match the care marks':
        target.personId==='attendant'&&questStep==='match'?'Show the claim ticket':target.label);
  }
  function useTarget(pointer=null) {
    if(!canWalk())return;
    target=pointer?currentTarget(pointer):currentTarget(null,true,target);
    if(!target)return;
    if(target.kind==='door') {startTransition(false);return;}
    visitor.talkingTo=target.personId||null;
    tales.interact(target);
  }

  function leaveFromMenu(){
    if(mode!=='shop'||departing)return;
    setScan(false);
    closeMenu();
    if(controller.position.distanceTo(doorway)<2){startTransition(false);return;}
    departing=true;
    updateControl();
    find('night-curtain').classList.add('closed');
    setTimeout(()=>{
      if(mode==='shop'&&visible){
        controller.setPose(doorway,0,0);
        camera.position.copy(controller.position);
        departing=false;
        startTransition(false);
      } else departing=false;
      find('night-curtain').classList.remove('closed');
    },220);
  }

  function positionCamera(dt,seconds,now) {
    if(scanning){
      camera.position.set(Math.sin(scanAngle)*17,scanHeight,Math.cos(scanAngle)*17);
      look.set(0,1,0);
      return;
    }
    if(mode==='entering'||mode==='leaving') {
      const inside=mode==='entering';
      const progress=Math.min(1,(now-motionStart)/motionDuration);
      travelThroughDoor(progress,inside);
      if(progress>=1)finishTransition(inside);
      return;
    }
    const glide=reduced.matches?1:Math.min(1,dt*4);
    if(mode==='street') {
      orbit+=angleGap(orbit,turn+(manual||reduced.matches?0:Math.sin(seconds*.35)*.05))*glide;
      outsideCamera(orbit,desiredPosition,desiredLook);
      camera.position.lerp(desiredPosition,glide);
      look.lerp(desiredLook,glide);
    } else {
      openAngle+=(Number(doorOpen)*.07-openAngle)*Math.min(1,dt*4);
      controller.update(dt,{blocked:!canWalk(),reducedMotion:reduced.matches});
      camera.position.copy(controller.position);
      const speaking=visitor.talkingTo&&minds.get(visitor.talkingTo)?.person;
      const subject=speaking||picked;
      if(subject) {
        const point=world(subject.x,subject.y);
        const head=speaking&&avatars.actors.get(speaking.id)?.vrm.humanoid.getRawBoneNode('head');
        if(head){
          head.getWorldPosition(desiredLook);
          desiredLook.y-=.04;
        }else desiredLook.set(point.x,speaking?1.42:1.38,point.z);
        desiredLook.sub(camera.position).normalize();
        followAim.lerp(desiredLook,reduced.matches?1:1-Math.exp(-dt*9)).normalize();
      } else followAim.copy(controller.getLookDirection());
      look.copy(camera.position).addScaledVector(followAim,5);
      visitor.x=camera.position.x/scale.x+WORLD.w/2;
      visitor.y=(camera.position.z+3.9)/scale.z;
      visitor.eyeHeight=camera.position.y;
    }
  }
  function draw(now) {
    requestAnimationFrame(draw);
    const dt=last?Math.min(.07,(now-last)/1000):1/60;
    last=now;
    if(!visible||document.hidden||!surface.clientWidth)return;
    const seconds=now/1000;
    positionCamera(dt,seconds,now);
    camera.lookAt(look);
    street.doorPivot.rotation.y=openAngle;
    street.repairNotice.visible=Boolean(laundryMachines.get(10)?.fault);
    street.handoverNotice.visible=Boolean(window.laundromatHandover);
    if(lampLast!==lightsOn) {room.updateLighting(lightsOn);lampLast=lightsOn;}
    if(neonLast!==neonOn) {street.setNeon?.(neonOn);neonLast=neonOn;}
    for(const [i,machine] of laundryMachines)room.updateMachine(i,machine,elapsed/1000);
    if(!scanning)people.update(minds,reduced.matches?0:seconds,dt,avatars.actors);
    avatars.update(minds,reduced.matches?0:seconds,scanning?0:dt);
    room.updateLife?.(reduced.matches?0:seconds);
    if(scan?.visible) {
      scan.material.uniforms.sweep.value=reduced.matches?15:-8+(seconds*2.1)%16;
      scan.material.uniforms.resolution.value=renderer.getPixelRatio();
    }
    atmosphere.setQuality?.(film.getQuality?.());
    atmosphere.update(seconds,mode!=='shop',scanning,lightsOn,!reduced.matches);
    film.render(scene,camera,seconds,scanning);
    if(mode==='shop') {
      refreshTarget(now);
      if(now-lastLabels>250) {updateLabels();lastLabels=now;}
    }
  }

  function turnBy(dx,dy) {
    manual=true;
    if(scanning){
      scanAngle-=dx*.007;
      scanHeight=Math.min(16,Math.max(2,scanHeight+dy*.04));
    } else if(mode==='street') {
        turn-=dx*.009;
        raised=Math.min(6.7,Math.max(.1,raised+dy*.026));
    } else if(mode==='shop' && !tales.active) {
      releaseFollow();
      controller.look(dx,dy);
    }
  }
  function releaseFollow(){
    if(!picked)return;
    camera.getWorldDirection(vector);
    controller.setLook(Math.atan2(-vector.x,-vector.z),Math.asin(vector.y));
    picked=null;
    follow.setAttribute('aria-pressed','false');
  }

  menuButton.addEventListener('click',toggleMenu);
  find('night-journal').addEventListener('click',()=>tales.lastLoad.journal());
  find('reset').addEventListener('click',()=>resetShiftClock(mode==='shop'));
  window.laundryShiftTick=shiftTick;
  scanButton.addEventListener('click',()=>setScan(!scanning));
  find('walk-door').addEventListener('click',()=>startTransition(true));
  find('walk-out').addEventListener('click',leaveFromMenu);
  find('watch-place').addEventListener('click',()=>{
    setScan(false);picked=null;closeMenu();
    controller.setPose(doorway,-.3,-.08);
  });
  find('watch-bench').addEventListener('click',()=>{
    setScan(false);picked=null;closeMenu();
    const bench=roomTargets.find(item=>item.id==='order-peg');
    if(!bench)return;
    const p=bench.position;
    viewFrom(new THREE.Vector3(p.x+.32,1.64,p.z-1.02),p);
  });
  find('watch-pink').addEventListener('click',()=>{
    setScan(false);picked=null;closeMenu();
    const person=occupants.find(item=>item.id==='window');
    if(!person)return;
    const p=world(person.x,person.y);
    const at=new THREE.Vector3(p.x,1.49,p.z);
    const heading=minds.get(person.id)?.heading??0;
    const offsets=[0,.66,-.66,1.32,-1.32,2.05,-2.05,Math.PI];
    let spot=null,best=-Infinity;
    for(const offset of offsets){
      const x=Math.cos(heading+offset)*1.26,z=Math.sin(heading+offset)*1.26;
      const point=new THREE.Vector3(p.x+x,1.64,p.z+z);
      const tile={x:point.x/scale.x+WORLD.w/2,y:(point.z+3.9)/scale.z};
      if(obstacles.some(rect=>pointInRect(tile,rect,12))||segmentBlocked(tile,person))continue;
      const fixtureGap=Math.min(...obstacles.map(rect=>Math.hypot(
        Math.max(rect.x-tile.x,0,tile.x-rect.x-rect.w)*scale.x,
        Math.max(rect.y-tile.y,0,tile.y-rect.y-rect.h)*scale.z
      )));
      const passerGap=Math.min(...occupants.filter(other=>other!==person).map(other=>
        Math.hypot((other.x-tile.x)*scale.x,(other.y-tile.y)*scale.z)
      ));
      const score=Math.min(fixtureGap,1.05)+Math.min(passerGap,.8)*.32-Math.abs(offset)*.085;
      if(score>best){best=score;spot=point;}
    }
    if(spot)viewFrom(spot,at);
    else focusPerson(person.id);
  });
  follow.addEventListener('click',()=>focusPerson('attendant'));
  find('watch-dryer').addEventListener('click',()=>{
    setScan(false);closeMenu();picked=null;
    const machine=roomTargets.find(item=>item.machineIndex===10);
    if(machine){
      const p=machine.position;
      viewFrom(new THREE.Vector3(p.x-1.22,1.64,p.z+.16),p);
    }
  });
  function viewFrom(point,at){
    controller.setPose(point);
    const direction=at.clone().sub(controller.position);
    controller.setLook(Math.atan2(-direction.x,-direction.z),Math.atan2(direction.y,Math.hypot(direction.x,direction.z)));
  }
  planLink.addEventListener('click',openPlan);
  find('watch-layouts').addEventListener('click',openStudio);
  find('night-interact').addEventListener('click',()=>useTarget());
  find('return-to-walkthrough').addEventListener('click',()=>{
    showStage(true);
    surface.focus({preventScroll:true});
  });
  find('night-mouse-look').addEventListener('click',async()=>{
    closeMenu();
    if(mode!=='shop')return;
    try {await surface.requestPointerLock?.();}
    catch {setText(find('night-walk-hint'),'Drag to look around - WASD to walk');}
  });
  find('night-fullscreen').addEventListener('click',async()=>{
    closeMenu();
    try {
      if(document.fullscreenElement)await document.exitFullscreen();
      else await stage.requestFullscreen?.();
    }catch{}
  });
  document.addEventListener('fullscreenchange',()=>{
    if(document.fullscreenElement===stage)stage.append(soundButton);
    else if(visible)stage.after(soundButton);
    else if(!find('layout-studio')?.hidden)stage.after(soundButton);
    else soundSlot.append(soundButton);
  });

  document.addEventListener('laundry:show-studio',()=>{
    studioReturn=visible;
    tales.close();
    if(studioReturn)showStage(false);
    stage.after(soundButton);
    audio.scene('studio');
  });
  document.addEventListener('laundry:hide-studio',()=>{
    if(studioReturn) {showStage(true);surface.focus({preventScroll:true});}
    else soundSlot.append(soundButton);
    audio.scene('shop');
    studioReturn=false;
  });
  soundButton.addEventListener('click',async()=>{
    if(audioOn) {
      audio.disable();audioOn=false;
      soundButton.setAttribute('aria-pressed','false');
      setText(soundButton,'Sound off');
    } else {
      soundButton.disabled=true;
      audioOn=await audio.enable();
      soundButton.disabled=false;
      soundButton.setAttribute('aria-pressed',String(audioOn));
      setText(soundButton,audioOn?'Sound on':'Sound unavailable');
    }
  });

  surface.addEventListener('pointerdown',event=>{
    if(event.button!==0||dragging||tales.active||(mode!=='street'&&mode!=='shop'))return;
    if(!menu.hidden){closeMenu();surface.focus({preventScroll:true});return;}
    surface.focus({preventScroll:true});
    if(document.pointerLockElement===surface) {useTarget();return;}
    dragging={id:event.pointerId,x:event.clientX,y:event.clientY,pendingX:0,pendingY:0,travel:0};
    surface.setPointerCapture(event.pointerId);
  });
  surface.addEventListener('pointermove',event=>{
    if(document.pointerLockElement===surface) {turnBy(event.movementX,event.movementY);return;}
    if(dragging?.id!==event.pointerId)return;
    const dx=event.clientX-dragging.x,dy=event.clientY-dragging.y;
    dragging.travel+=Math.hypot(dx,dy);
    dragging.x=event.clientX;dragging.y=event.clientY;
    dragging.pendingX+=dx;
    dragging.pendingY+=dy;
    if(dragging.travel>3){
      turnBy(dragging.pendingX,dragging.pendingY);
      dragging.pendingX=dragging.pendingY=0;
    }
  });
  surface.addEventListener('pointerup',event=>{
    if(dragging?.id!==event.pointerId)return;
    const click=dragging.travel<=3;
    dragging=null;
    if(click && mode==='shop' && !scanning)useTarget(event);
  });
  surface.addEventListener('lostpointercapture',()=>{dragging=null;});
  surface.addEventListener('wheel',event=>{
    if(mode!=='street')return;
    event.preventDefault();manual=true;
    range=Math.min(1.23,Math.max(.72,range+Math.sign(event.deltaY)*.045));
  },{passive:false});

  const thumb=find('night-thumbstick'),knob=thumb.querySelector('.thumbstick-knob');
  function thumbMove(event) {
    if(joystick!==event.pointerId)return;
    const rect=thumb.getBoundingClientRect();
    let x=(event.clientX-(rect.x+rect.width/2))/29;
    let y=(event.clientY-(rect.y+rect.height/2))/29;
    const length=Math.hypot(x,y);
    if(length>1) {x/=length;y/=length;}
    knob.style.transform=`translate(${x*24}px,${y*24}px)`;
    releaseFollow();
    controller.setTouchMove(x,-y);
  }
  thumb.addEventListener('pointerdown',event=>{
    if(!canWalk()||joystick!=null)return;
    event.preventDefault();joystick=event.pointerId;
    thumb.setPointerCapture(event.pointerId);
    thumbMove(event);
  });
  thumb.addEventListener('pointermove',thumbMove);
  function releaseThumb(event) {
    if(joystick!==event.pointerId)return;
    joystick=null;knob.style.transform='';
    controller.setTouchMove(0,0);
  }
  thumb.addEventListener('pointerup',releaseThumb);
  thumb.addEventListener('pointercancel',releaseThumb);
  thumb.addEventListener('lostpointercapture',releaseThumb);

  window.addEventListener('keydown',event=>{
    if(!visible||tales.active||/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName))return;
    if(event.code==='KeyE'&&canWalk()&&!event.repeat) {event.preventDefault();useTarget();return;}
    if(event.code==='Escape') {
      if(scanning)setScan(false);
      else if(!menu.hidden)closeMenu();
      else if(mode==='shop')toggleMenu();
    }
    if(mode==='street') {
      const arrows={ArrowLeft:[-25,0],ArrowRight:[25,0],ArrowUp:[0,-20],ArrowDown:[0,20]};
      if(arrows[event.key]) {event.preventDefault();turnBy(...arrows[event.key]);}
    }
    if(canWalk()&&['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.code))releaseFollow();
  });
  surface.addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    if(ending)return;
    ending=true;
    tales.close();showStage(false);
    soundButton.hidden=true;
    find('return-to-walkthrough').hidden=true;
    find('step-outside').hidden=false;
    audio.dispose();controller.dispose();tales.dispose();
    avatars.dispose();weather.dispose();
    delete window.laundryShiftTick;
    if(mode==='street'||mode==='entering'||mode==='leaving') {roomPage.hidden=true;entry.hidden=false;}
    else {roomPage.hidden=false;resize();}
  },{once:true});
  announce('street');
  entry.hidden=true;
  find('step-outside').hidden=true;
  soundButton.hidden=false;
  showStage(true);
  outsideCamera(orbit,camera.position,look);
  audio.scene('street');
  applyWeather();
  weather.start();
  updateShiftText();
  requestAnimationFrame(draw);
}
