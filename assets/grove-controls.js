/* Optional, title-only mixer. The BGM and effects toggles keep their original
 * Python storage keys. A blocked or malformed store still allows session use. */
(() => {
  'use strict';
  const audio=window.groveAudio;
  const app=document.getElementById('modern-app');
  const bar=app?.querySelector('.nr-toolbar');
  if(!audio || !bar || !window.HTMLDialogElement?.prototype.showModal)return;
  const el=(tag,text)=>{
    const node=document.createElement(tag);
    if(text)node.textContent=text;
    return node;
  };
  const open=el('button','音量');
  open.type='button';
  open.className='nr-button nr-icon-button grove-volume';
  open.setAttribute('aria-haspopup','dialog');
  open.hidden=true;
  bar.prepend(open);
  const dialog=el('dialog');
  dialog.className='grove-mixer';
  const title=el('h2','音のバランス');
  title.id='grove-volume-title';
  dialog.setAttribute('aria-labelledby',title.id);
  const close=el('button','とじる');
  close.type='button';
  const head=el('div');
  head.append(title,close);
  const status=el('p');
  status.setAttribute('role','status');
  const message='♪ OFFで音楽、効果音 OFFで効果音と声が止まります。';
  status.textContent=message;
  dialog.append(head);
  const initial=audio.levels();
  for(const [key,name] of Object.entries({master:'全体',music:'音楽',effects:'効果音',voice:'声'})){
    const label=el('label'), range=el('input'), percent=el('span');
    range.type='range';
    range.min='0';range.max='100';range.step='5';range.value=String(initial[key]);
    range.setAttribute('aria-label',name+'の音量');
    function show() {
      percent.textContent=range.value+'%';
      range.setAttribute('aria-valuetext',percent.textContent);
    }
    show();
    range.addEventListener('input',()=>{
      show();
      if(!audio.setLevel(key,Number(range.value)))status.textContent='保存できないため、今回だけの音量です。';
    });
    range.addEventListener('change',()=>{
      if(key==='effects')audio.cue('select');
      if(key==='voice')audio.preview();
    });
    label.append(el('span',name),range,percent);
    dialog.append(label);
  }
  const credit=el('p','音声合成：ZEN-TTS（');
  const link=el('a','https://zenryokukikai.com');
  link.href='https://zenryokukikai.com';
  link.target='_blank';
  link.rel='noopener noreferrer';
  credit.append(link,' ）');
  dialog.append(status,credit);
  document.body.append(dialog);
  for(const type of ['keydown','keypress','keyup'])dialog.addEventListener(type,e=>e.stopPropagation());
  open.addEventListener('click',()=>{if(!dialog.open && audio.active)dialog.showModal();});
  close.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{
    audio.stopPreview();
    if(!open.hidden)open.focus({preventScroll:true});
  });
  const refresh=()=>{
    open.hidden=app.dataset.screen!=='home'||!audio.active;
    if(open.hidden && dialog.open)dialog.close();
  };
  const observer=new MutationObserver(refresh);
  observer.observe(app,{attributes:true,attributeFilter:['data-screen']});
  observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-grove-audio']});
  refresh();
})();
