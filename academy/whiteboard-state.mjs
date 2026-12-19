// A request may replace the board only while it is the latest requested view.
export function createBoardRequests(){
  let revision=0,pending=null;
  return {
    begin(kind,query=''){pending={revision:++revision,kind,query:String(query).slice(0,120)};return pending},
    current(ticket){return !!ticket&&ticket.revision===revision},
    finish(ticket){if(ticket?.revision===revision)pending=null},
    invalidate(){revision++;pending=null},
    pending(){return pending?{...pending}:null}
  };
}

export function describeBoard(view,overlay){
  if(overlay){
    const o=overlay;
    if(o.format==='learning_document')return {id:'learning_document',kind:'learning_document',title:'Private Biology document'};
    if(o.format==='teaching_material')return {id:'teaching:'+o.material.id+':'+o.material.revision+(o.problemIndex?':problem:'+o.problemIndex:''),kind:'teaching_material',title:o.material.title,text:o.problemText||o.material.content};
    if(o.format==='library_excerpt')return {id:'library:'+o.resource_id+':'+o.revision+':'+o.part,kind:'library_excerpt',title:o.title,section:o.locator,part:o.part,revision:o.revision,text:o.text };
    if(o.format==='teacher_media')return {id:'media:'+o.item.key,kind:o.item.kind||'media',title:o.item.title,source:o.item.source_url,text:o.item.evidence||'',state:o.displayState||'loading'};
    if(o.format==='local_visual')return {id:'visual:'+o.visual_id,kind:'diagram',title:o.title||o.visual_id,text:o.description||''};
    if(o.format==='notes_excerpt')return {id:'notes:'+o.notes.objective_id,kind:'notes',title:o.notes.section_title,text:o.notes.cues.map(c=>c.label+' '+c.note).join('\n')};
    if(o.format==='diagram')return {id:'diagram:'+o.diagram_id,kind:'diagram',title:o.title,text:o.description};
    if(o.format==='answer')return {id:'answer',kind:'answer',title:'Mr. Vox’s response',text:o.text};
    if(o.format==='catalog'||o.format==='library')return {id:o.format,kind:o.format,title:o.query||'Curriculum search'};
    return {id:o.format||'activity',kind:o.format||'activity',title:o.format||'Activity'};
  }
  if(view?.activity)return {id:'activity:'+JSON.stringify([view.anchor,view.version]),kind:view.activity.format||'activity',title:view.title,section:view.section_title,text:JSON.stringify(view.activity).slice(0,3000)};
  if(view)return {id:'lesson:'+JSON.stringify(view.anchor),kind:'lesson',title:view.title,section:view.section_title,text:[view.segment?.label,view.segment?.note,view.segment?.check].filter(Boolean).join('\n')};
  return {id:'empty',kind:'empty',title:'Whiteboard'};
}

// PDF positions are relative to the active page, so scrolling another page cannot move this page's saved position.
export function pdfPageFraction(page,viewport){
  const range=Math.max(0,page.height-viewport.height);
  return range?Math.min(1,Math.max(0,(viewport.top-page.top)/range)):0;
}
export function pdfPageScrollTop(scrollTop,page,viewport,fraction){
  return Math.max(0,scrollTop+page.top-viewport.top+Math.min(1,Math.max(0,Number(fraction)||0))*Math.max(0,page.height-viewport.height));
}

export function boardElementMatches(root,id){
  const el=root?.querySelector?.('[data-board-content]');
  return !!el&&el.dataset.boardId===id;
}

export function renderSourceBlocks(blocks,escape){
  if(!Array.isArray(blocks)||!blocks.length)return '';
  return blocks.map((b,i)=>{
    const attr=' data-board-block="'+i+'"';
    if(b.kind==='table'&&Array.isArray(b.rows))return '<table class="source-table"'+attr+'><tbody>'+b.rows.map(row=>'<tr>'+row.map(cell=>'<td>'+escape(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
    if(b.kind==='heading')return '<h4'+attr+'>'+escape(b.text||'')+'</h4>';
    if(b.kind==='bullet')return '<ul><li'+attr+'>'+escape(b.text||'')+'</li></ul>';
    return '<p'+attr+'>'+escape(b.text||'')+'</p>';
  }).join('');
}
