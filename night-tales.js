import {makeLastLoad} from './last-load.js?v=20261202-koenji';

export function makeNightTales({host, onOpen, onClose, onChange, onSound, getMind, getMachine, onLayouts, onFollow, getWeather, onRestart, onDecision, onQuest}) {
  const storageKey='11-47-night-notes-v1';
  const initial={sockFound:false,sockReturned:false,bookRead:false,lightOn:true,tokenSeen:false,note:''};
  let state={...initial};
  try {
    const stored=JSON.parse(sessionStorage.getItem(storageKey)||'null');
    if(stored && typeof stored==='object') {
      for(const key of ['sockFound','sockReturned','bookRead','lightOn','tokenSeen']) if(typeof stored[key]==='boolean') state[key]=stored[key];
      if(typeof stored.note==='string') state.note=stored.note.slice(0,180);
    }
  } catch {}
  let active=false;
  let previousFocus=null;
  let closeCallback=null;

  const panel=document.createElement('section');
  panel.className='night-dialogue';
  panel.hidden=true;
  panel.setAttribute('role','dialog');
  panel.setAttribute('aria-modal','true');
  panel.setAttribute('aria-label','A moment in the laundromat');
  panel.innerHTML=`<button class="tale-close" type="button" aria-label="Close conversation">×</button>
    <p class="tale-speaker"></p><h2 tabindex="-1"></h2><div class="tale-lines"></div><div class="tale-actions"></div>`;
  host.append(panel);
  const speaker=panel.querySelector('.tale-speaker');
  const title=panel.querySelector('h2');
  const lines=panel.querySelector('.tale-lines');
  const actions=panel.querySelector('.tale-actions');

  function save(changes) {
    Object.assign(state,changes);
    try {sessionStorage.setItem(storageKey,JSON.stringify(state));}catch{}
    onChange?.({...state});
  }
  function button(label,callback) {
    const control=document.createElement('button');
    control.type='button';
    control.textContent=label;
    control.addEventListener('click',callback);
    actions.append(control);
    return control;
  }
  function paragraph(text) {
    const p=document.createElement('p');
    p.textContent=text;
    lines.append(p);
  }
  function open(by,heading,text,options=[],settings={}) {
    previousFocus=active?previousFocus:document.activeElement;
    closeCallback=settings.afterClose||null;
    active=true;
    speaker.textContent=by;
    speaker.hidden=!by;
    title.textContent=heading;
    lines.replaceChildren();
    panel.dataset.theme=settings.theme||'conversation';
    for(const line of text) paragraph(line);
    panel.querySelector('.stamp-controls')?.remove();
    actions.replaceChildren();
    settings.content?.(lines,actions);
    for(const option of options) button(option.label,option.action);
    button('Keep walking',close);
    panel.hidden=false;
    host.dataset.reading='true';
    onOpen?.();
    title.focus({preventScroll:true});
  }
  function close() {
    if(!active)return;
    active=false;
    panel.hidden=true;
    host.dataset.reading='false';
    const callback=closeCallback;
    closeCallback=null;
    callback?.();
    onClose?.();
    if(previousFocus?.isConnected && !previousFocus.closest('[hidden]')) previousFocus.focus({preventScroll:true});
    previousFocus=null;
  }
  const lastLoad=makeLastLoad({open,close,onChange:onQuest,onSound,getWeather,onRestart,onDecision,getMachine});
  panel.querySelector('.tale-close').addEventListener('click',close);
  panel.addEventListener('keydown',event=>{
    if(event.key==='Escape') {event.preventDefault();event.stopPropagation();close();return;}
    if(event.key!=='Tab')return;
    const controls=[...panel.querySelectorAll('button,input,textarea,a[href]')].filter(el=>!el.disabled&&!el.hidden);
    if(!controls.length)return;
    const first=controls[0],last=controls.at(-1);
    if(event.shiftKey && (document.activeElement===first || document.activeElement===title)) {
      event.preventDefault();last.focus();
    } else if(!event.shiftKey && document.activeElement===last) {
      event.preventDefault();first.focus();
    }
  });

  function showBook() {
    save({bookRead:true});
    onSound?.('paper');
    open('The notebook beside the bench','Whoever’s here next',[
      '11:18 — Rain dripped through the rail bridge again. The umbrella with the taped handle is spare.',
      '11:39 — Blue sock on the folding table. If it’s yours, its other half is clipped by the window.',
      state.sockReturned ? '11:47 — Two blue socks, together again.' : 'The next line is empty.'
    ],[
      {label:'Leave a line',action:editNote},
      {label:'The last load',action:lastLoad.journal},
      {label:'Look at tomorrow’s sketches',action:()=>{close();onLayouts?.();}}
    ]);
    if(state.note)paragraph(`Your note — ${state.note}`);
  }
  function editNote() {
    actions.replaceChildren();
    const label=document.createElement('label');
    label.textContent='For the next person';
    label.htmlFor='night-guest-note';
    const input=document.createElement('textarea');
    input.id='night-guest-note';
    input.maxLength=180;
    input.rows=2;
    input.value=state.note;
    input.placeholder='A line before you go…';
    lines.append(label,input);
    button('Leave it in the book',()=>{
      const note=input.value.trim().slice(0,180);
      save({note});
      onSound?.('paper');
      showBook();
    });
    button('Close the book',close);
    input.focus();
  }
  function person(id) {
    const mind=getMind(id), phase=mind?.phase || '';
    if(id==='attendant') {
      const machine=getMachine(10);
      const line=machine?.fault
        ? phase==='servicing' ? '“The terminal says replace the whole drum. I’m trying a new belt first.”'
          : '“The red light on Three? I’ll get to it. There’s always one machine with other plans.”'
        : '“Three’s turning again. I’ll leave the next shift a note. The aisle still needs looking at.”';
      open('Night attendant','Still here',[
        line,
        state.sockReturned ? '“Oh, you found the sock. Thank you. Small things go missing in here.”' : '“If you find a blue sock, there’s a little lost-and-found line by the window.”'
      ],[{label:'Watch the rest of the round',action:()=>{close();onFollow?.('attendant');}}]);
      return;
    }
    const names={mere:'Mere',window:'Woman by the window',sleeping:'Man by the bench',bluecoat:'Blue coat',student:'Student',reader:'Reader',scarf:'Red scarf',raincoat:'Mustard vest'};
    const role=mind?.person?.avatarId||id;
    const busy=phase==='folding'||phase==='loading'||phase==='unloading';
    const quote={
      mere:busy?'“I always lose track of which edge I’ve already folded.”':'“I came in for one load. The rain seems to have settled in.”',
      window:state.sockReturned?'“You found the other one? They belong to my daughter. I was about to give up.”':state.sockFound?'“Oh! The other one’s clipped by the window. Would you put them together?”':'“One tiny blue sock. I’ve checked the drum three times.”',
      sleeping:'“I open the bakery at five. Wake me if you hear my dryer.”',
      bluecoat:'“My visor kept sending me back to the station. I switched it off at the bridge.”',
      student:'“We rehearsed under the tracks. Couldn’t hear our drummer when a train went over.”',
      reader:'“I hem trousers at a secondhand shop. Here I get two chapters between loads if nobody asks for a hand.”',
      scarf:'“The record shop closed an hour ago. I can still hear the last side I played.”',
      raincoat:'“If you’re going out, take the umbrella with tape on the handle. It’s mine. I’m here most nights.”',
      courier:'“The last delivery took me back across the tracks. I’m leaving the jacket in until it’s actually dry.”',
      nightshift:'“The station turnstiles didn’t mind the rain. My boots did.”',
      vendor:'“My stall’s cloth banner is in the wash. The scanner can wait until morning.”',
      hoodie:'“I caught a train as far as Kōenji. I’ll walk the rest once my sleeves dry.”',
      dj:'“I played across the tracks. It’s the first place tonight I can tell the sound is coming from one machine.”',
      nurse:'“The clinic closes before nine. I’m always the last one to leave.”',
      mechanic:'“The chain on my bike slipped by the station. I should’ve brought the apron I don’t mind getting dirty.”',
      tailor:'“The shop next door asked if I could get a curtain back before they open. My own laundry can wait.”',
      photographer:'“The last train was in my frame for about a second. The rain’s been in every frame.”'
    }[role] || '“A few more minutes, I think.”';
    open('',names[id]||mind?.person?.name||'A late arrival',[quote]);
  }
  function interact(target) {
    if(active || !target)return;
    if(lastLoad.interact(target))return;
    if(target.kind==='person'){person(target.personId);return;}
    switch(target.id) {
      case 'blue-sock':
        if(state.sockFound)return;
        save({sockFound:true});
        onSound?.('paper');
        open('On the folding table','One blue sock',[
          'It’s still warm, with a little white stitch at the heel.',
          'Its other half is clipped by the front window. You put this one in your pocket.'
        ]);
        break;
      case 'sock-line':
        if(state.sockFound&&!state.sockReturned){
          save({sockReturned:true});
          onSound?.('paper');
          open('The lost-and-found line','A pair, at last',[
            'You clip the blue sock beside the other one.',
            'The woman in pink notices. She smiles and gives you a small wave.'
          ]);
        } else {
          open('By the window','Things left behind',[
            state.sockReturned?'Two tiny blue socks hang side by side.':'One little blue sock, waiting for its other half.',
            'The tag says, “Forgotten something? It stays here until you come back.”'
          ]);
        }
        break;
      case 'night-book':showBook();break;
      case 'table-lamp':
        save({lightOn:!state.lightOn});
        onSound?.('switch');
        break;
      case 'coin-tray':
        save({tokenSeen:true});
        onSound?.('coin');
        open('A small dish','For the next person',[
          'Two spare coins, a bent hairpin and a handwritten note.',
          '“Short by one coin? Take it. Leave one another night.”'
        ]);
        break;
      case 'umbrella-rack':
        open('By the entrance','Borrow it if you need it',[
          'Three umbrellas. One has a taped handle.',
          'A label on the rack says, “Bring it back when the sun comes out.”'
        ]);
        break;
      case 'soap-dispenser':
        onSound?.('switch');
        open('The soap dispenser','The familiar click',[
          'The faded button still works. Small detergent packets sit behind the glass.',
          'Someone has taped a paper crane to the corner.'
        ]);
        break;
      default:
        if(target.machineIndex!=null) {
          const machine=getMachine(target.machineIndex);
          const status=machine?.fault?'The red light is on. The attendant is on the round.'
            :machine?.running?'The drum turns, slows, then starts in the other direction.'
            :machine?.finished?'The drum has stopped. Its load is ready for its owner.'
            :'The glass is cool. Someone has wiped the handle dry.';
          open(target.label,'Listen for a moment',[status]);
        }
    }
  }
  onChange?.({...state});
  return {interact,close,lastLoad,get active(){return active;},get state(){return {...state};},dispose(){panel.remove();}};
}
