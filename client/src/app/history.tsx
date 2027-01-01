import React, { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { study, type Page } from '../services/study';
import { Action, Card, Copy, StudyPage } from '../components/sprint/StudyUI';
import { useUserStore } from '../stores/useUserStore';

export default function History() {
  const userId = useUserStore(s => s.userId);
  return <Attempts key={userId} />;
}

function Attempts() {
  const router = useRouter();
  const [page,setPage] = useState<Page>({items:[],nextCursor:null});
  const [cursor,setCursor] = useState<string>();
  const [retry,setRetry] = useState(0);
  const [loading,setLoading] = useState(true);
  const [failed,setFailed] = useState(false);
  useEffect(()=>{
    let live = true;
    setFailed(false);
    setLoading(true);
    study.history(cursor).then(next=>{
      if (live) setPage(prev=>({...next,items:[...prev.items,...next.items]}));
    }).catch(()=>{ if(live) setFailed(true); }).finally(()=>{ if(live) setLoading(false); });
    return ()=>{ live=false; };
  },[cursor,retry]);

  return <StudyPage>
    {!failed && !loading && !page.items.length && <Copy>Finish a sprint to see your first result here.</Copy>}
    {page.items.map(row=><Card key={row._id}>
      <Copy muted>{new Date(row.completedAt).toLocaleString()}</Copy>
      <Copy title>{row.isReview?'Review':row.mode==='learn'?'Learn':'Ranked'}{row.verified?' · '+row.totalCorrect+' / '+row.totalQuestions:''}</Copy>
      {row.verified && row.sprintId
        ? <Action label="Review answers" onPress={()=>router.push({pathname:'/sprint/results',params:{sprintId:row.sprintId}})}/>
        : <Copy>Unverified · Original answers unavailable</Copy>}
    </Card>)}
    {loading ? <Copy>Loading attempts…</Copy> : failed
      ? <Action label="Couldn’t load history. Retry" onPress={()=>setRetry(n=>n+1)}/>
      : page.nextCursor && <Action label="Older attempts" onPress={()=>setCursor(page.nextCursor!)}/>}
  </StudyPage>;
}
