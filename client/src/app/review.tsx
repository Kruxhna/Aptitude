import React, { useCallback, useState } from 'react';
import { useRouter, useFocusEffect } from 'expo-router';
import { useUserStore } from '../stores/useUserStore';
import { study, type Filter, type NotebookEntry } from '../services/study';
import { Action, Card, Copy, StudyPage } from '../components/sprint/StudyUI';

export default function Review() {
  const id = useUserStore(s=>s.userId);
  return <Notebook key={id}/>;
}

function Notebook() {
  const [filter,setFilter] = useState<Filter>('due');
  const [retry,setRetry] = useState(0);
  const [items,setItems] = useState<NotebookEntry[]>();
  const [failed,setFailed] = useState(false);
  const router = useRouter();
  useFocusEffect(useCallback(()=>{
    let live=true;
    setFailed(false);
    setItems(undefined);
    study.notebook(filter).then(rows=>{ if(live) setItems(rows); }).catch(()=>{ if(live) setFailed(true); });
    return ()=>{live=false;};
  },[filter,retry]));
  const start=(entries:NotebookEntry[])=>router.push({
    pathname:'/sprint/[type]',params:{type:'quick',mode:'learn',reviewIds:entries.map(r=>r.questionId).join(',')},
  });
  const available=items?.filter(row=>row.available).slice(0,5)??[];
  return <StudyPage>
    {(['due','missed','saved'] as const).map(key=><Action key={key}
      label={({due:'Due today',missed:'All misses',saved:'Saved'})[key]+(filter===key?' ✓':'')} onPress={()=>setFilter(key)}/>)}
    {failed ? <Action label="Couldn’t load questions. Retry" onPress={()=>setRetry(v=>v+1)}/>
      : !items ? <Copy>Opening notebook…</Copy>
      : !items.length && <Copy>{filter==='due'?'Nothing due today. New mistakes appear tomorrow.':'No questions here yet.'}</Copy>}
    {available.length>1 && <Action label={'Review '+available.length+' questions'} onPress={()=>start(available)}/>}
    {items?.map(row=><Card key={row._id}>
      <Copy title>{row.text}</Copy>
      <Copy muted>{[row.reason,row.tag,row.reported?'Reported':!row.available?'Withdrawn':row.dueDay?'Due '+row.dueDay:row.reason?'Reviewed':'Saved'].filter(Boolean).join(' · ')}</Copy>
      {row.available && <Action label="Retry now" onPress={()=>start([row])}/>}
      <Action label="Original solution" onPress={()=>router.push({pathname:'/sprint/results',params:{sprintId:row.lastSprintId}})}/>
      {row.saved && <Action label="Remove bookmark" onPress={async()=>{
        try { await study.edit(row.lastSprintId,row.questionId,{saved:false}); setRetry(v=>v+1); }
        catch { setFailed(true); }
      }}/>}
    </Card>)}
  </StudyPage>;
}
