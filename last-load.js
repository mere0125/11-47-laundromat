const careMarks = [
  {id:'wash', label:'Wash cold', mark:'wash'},
  {id:'dry', label:'Dry low', mark:'dry'},
  {id:'fold', label:'Fold flat', mark:'fold'},
  {id:'line', label:'Hang to dry', mark:'line'}
];
const claimCode = ['wash','dry','fold'];
const stampOrder = ['dry','line','fold','wash'];
const stageCopy = {
  find:'Look for the amber claim ticket beside the night book.',
  match:'Bring the claim ticket to Dryer 03 or show it to the attendant.',
  return:'Find the woman in the pink coat and give her the claim ticket.',
  decide:'Decide whether to leave the light on for the next customer.',
  open:'The uniform is packed. The light stays on.',
  closed:'The uniform is packed. The shop is closed for tonight.'
};

export function makeLastLoad({open, close, onChange, onSound, getWeather, onRestart, onDecision, getMachine}) {
  let step = 'find';
  let stamps = [];

  function next(value) {
    step = value;
    onChange?.({claimTaken:step !== 'find'}, step, stageCopy[step]);
  }
  function restart() {
    stamps = [];
    next('find');
  }
  function stampList(container, ids, filled = []) {
    const row = document.createElement('div');
    row.className = 'claim-stamps';
    for (const id of ids) {
      const cell = document.createElement('span');
      cell.className = 'claim-stamp';
      const mark = careMarks.find(item => item.id === id);
      if (mark) {
        cell.dataset.mark = mark.mark;
        cell.textContent = mark.label;
      } else {
        cell.textContent = 'Blank';
      }
      if (filled.includes(id)) cell.classList.add('stamp-set');
      row.append(cell);
    }
    container.append(row);
    return row;
  }
  function ticket(back) {
    open('Claim ticket 47','Tomorrow’s uniform',[
      'A strip of amber paper, creased where it was clipped to the bench.',
      'The care marks are stamped in the order the uniform was handled.'
    ],back?[{label:'Back to the stamps',action:back}]:[],{theme:'claim',content:container=>stampList(container,claimCode)});
  }
  function weatherCard() {
    const info = getWeather();
    open('The night book','Outside the window',[
      info.label,
      `${info.arrived} let in since you arrived. ${info.turnedAway} turned away. ${info.departed} went home.`,
      `An arrival about every ${info.interval} seconds. After folding and returning to the door, guests wait another ${info.linger} seconds before leaving.`,
      'In this model, more rain brings more people looking for a lit room. The weather setting stays fixed for each shift.'
    ],[
      ...(info.liveAvailable?[{label:'Start with Tokyo weather',action:()=>{close();onRestart('current');}}]:[]),
      {label:'Start a dry comparison',action:()=>{close();onRestart('dry');}},
      {label:'Replay the rainy story',action:()=>{close();onRestart('rain');}}
    ],{theme:'journal',content:container=>{
      const detail=document.createElement('p');
      if(info.source){
        const source=document.createElement('a');
        source.href=info.source.url;
        source.target='_blank';
        source.rel='noopener noreferrer';
        source.textContent=info.source.name;
        detail.append(source);
      }else{
        detail.textContent=info.liveAvailable?'You can start a new shift with the latest Tokyo estimate.':'Tokyo weather is unavailable. The rainy story and dry comparison can still be played.';
      }
      container.append(detail);
    }});
  }
  function journal() {
    const info = getWeather();
    const options = [{label:'Weather and arrivals',action:weatherCard}];
    if(step !== 'find') options.unshift({label:'Read the claim ticket',action:ticket});
    if(step === 'decide') options.unshift({label:'Decide for tonight',action:choose});
    open('The night book','The last load',[
      'The woman in pink is waiting for her daughter’s uniform. Somewhere in the shop is the ticket that goes with it.',
      stageCopy[step],
      `${info.shortLabel}. ${info.arrived} late ${info.arrived === 1 ? 'arrival' : 'arrivals'} let in.`
    ],options,{theme:'journal'});
  }
  function choose() {
    open('At the end of the night','Leave the light on?',[
      'She folds the uniform over her arm. The attendant looks out through the glass.',
      '“We can leave the sign lit a little longer, if you think someone else is coming.”'
    ],[
      {label:'Leave it on',action:()=>end('open')},
      {label:'Close for tonight',action:()=>end('closed')}
    ],{theme:'claim'});
  }
  function end(value) {
    next(value);
    onDecision(value);
    const line = value === 'open' ? 'The sign stays lit. A late customer can still walk in from the street.' : 'The last load is claimed. The sign goes dark, and anyone else will have to come back tomorrow.';
    open('Last load','A little less rain',[
      'The woman in pink slips the uniform into her bag. Tomorrow’s clothes are ready.',
      line
    ],[{label:'See tonight’s record',action:weatherCard}],{theme:'claim'});
  }
  function puzzle() {
    open('Dryer 03','Match the care marks',[
      'Stamp the three care marks in the same order as the marks on the claim ticket.'
    ],[{label:'Look at the ticket',action:()=>ticket(puzzle)}],{theme:'claim',content:(container, actions)=>{
      const slots = stampList(container, [null,null,null]);
      const status = document.createElement('p');
      status.className = 'claim-feedback';
      status.setAttribute('role','status');
      container.append(status);
      const controls = document.createElement('div');
      controls.className = 'stamp-controls';
      for (const id of stampOrder) {
        const item = careMarks.find(mark => mark.id === id);
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.mark = item.mark;
        button.textContent = item.label;
        button.addEventListener('click',()=>{
          if (id !== claimCode[stamps.length]) {
            status.textContent = 'That mark doesn’t match this space. Check the ticket and try again.';
            return;
          }
          stamps.push(id);
          onSound?.('switch');
          if(stamps.length === claimCode.length) {
            next('return');
            open('Dryer 03','The ticket matches',[
              'The strip on the machine and the strip in your hand belong to the same load.',
              'Bring the ticket back to the woman in pink.'
            ],[],{theme:'claim',content:target=>stampList(target,claimCode,claimCode)});
          } else {
            paintStamps();
            status.textContent = `${stamps.length} of three marks match.`;
          }
        });
        controls.append(button);
      }
      function paintStamps() {
        [...slots.children].forEach((cell,i)=>{
          const mark = careMarks.find(item => item.id === stamps[i]);
          cell.textContent = mark?.label ?? 'Blank';
          if(mark) cell.dataset.mark = mark.mark;
          cell.classList.toggle('stamp-set',Boolean(mark));
        });
      }
      paintStamps();
      actions.before(controls);
    }});
  }
  function interact(target) {
    if(target.id === 'order-peg') {
      if(step === 'find') {
        next('match');
        onSound?.('paper');
        ticket();
      } else ticket();
      return true;
    }
    if(step === 'match' && (target.machineIndex === 10 || target.personId === 'attendant')) {
      puzzle();
      return true;
    }
    if(target.personId !== 'window') return false;
    if(step === 'find') {
      open('Woman in the pink coat','The school uniform',[
        '“My daughter needs it in the morning. I clipped the claim ticket by the night book. Would you check which load it is?”'
      ],[{label:'Open the night book',action:journal}]);
      return true;
    }
    if(step === 'match') {
      open('Woman in the pink coat','The amber ticket',[
        '“That’s it. The three care marks on the ticket should match the strip on Dryer 03.”'
      ],[{label:'Read the claim ticket',action:ticket}]);
      return true;
    }
    if(step === 'return') {
      const waiting = getMachine(10)?.fault;
      if(waiting){
        open('Woman in the pink coat','Waiting for Number Three',[
          '“That’s the right ticket. Number Three is still down. I’ll be here when the attendant finishes.”'
        ]);
        return true;
      }
      open('Woman in the pink coat','A name inside the collar',[
        '“There it is. I put a white stitch inside the collar so she could tell it from the others.”',
        '“Would you leave a light for the next person? The rain makes it hard to see which shops are still open.”'
      ],[{label:'Hand over the ticket',action:()=>{next('decide');choose();}}]);
      return true;
    }
    if(step === 'decide') {
      choose();
      return true;
    }
    return false;
  }
  return {interact,journal,restart,get step(){return step;},get hint(){return stageCopy[step];}};
}
