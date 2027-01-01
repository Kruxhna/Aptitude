import React, { useEffect, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useUserStore } from '../../stores/useUserStore';
import { study, type Receipt } from '../../services/study';
import { Action, Card, Copy, StudyPage } from '../../components/sprint/StudyUI';
import { NotebookActions } from '../../components/sprint/NotebookActions';
import { AnswerReview } from '../../components/sprint/AnswerReview';

export default function SprintResultsScreen() {
  const {sprintId} = useLocalSearchParams<{sprintId:string}>();
  const userId = useUserStore(s=>s.userId);
  return <SavedResult key={userId+':'+sprintId} id={sprintId}/>;
}

function SavedResult({id}:{id:string}) {
  const router = useRouter();
  const [receipt,setReceipt] = useState<Receipt>();
  const [retry,setRetry] = useState(0);
  const [failed,setFailed] = useState(false);
  useEffect(()=>{
    let live = true;
    setFailed(false);
    if (!id) { setFailed(true); return; }
    study.receipt(id).then(data=>{ if(live) setReceipt(data); })
      .catch(()=>{ if(live) setFailed(true); });
    return ()=>{ live=false; };
  },[id,retry]);
  return <SafeAreaView style={{flex:1}}><StudyPage>
    {failed ? <Card>
      <Copy>Couldn’t open the original result.</Copy>
      {id && <Action label="Retry" onPress={()=>setRetry(v=>v+1)}/>}
    </Card> : !receipt ? <Copy>Opening saved result…</Copy> : <>
      <Card>
        <Copy muted>{new Date(receipt.completedAt).toLocaleString()}</Copy>
        <Copy title>{receipt.totalCorrect} / {receipt.totalQuestions} correct · {Math.round(receipt.accuracy*100)}%</Copy>
        <Copy>{receipt.isReview?'Review · No rewards':receipt.mode==='learn'?'Learn':receipt.rated?'Ranked':'Unrated'}</Copy>
        {!receipt.isReview && <Copy>+{receipt.xpEarned} XP · +{receipt.gemsEarned??0} gems · {receipt.streak.current} day streak</Copy>}
        {receipt.rated && Object.entries(receipt.ratingDeltas??{}).filter(([,v])=>v!==0)
          .map(([name,v])=><Copy key={name}>{name}: {v>0?'+':''}{v}</Copy>)}
        {receipt.pathProgressUpdate && <Copy>Lesson completed</Copy>}
      </Card>
      {receipt.results.some(r=>!r.correct) && <Action label="Retry missed" onPress={()=>router.push({
        pathname:'/sprint/[type]',params:{type:'quick',mode:'learn',reviewIds:receipt.results.filter(r=>!r.correct).slice(0,5).map(r=>r.questionId).join(',')},
      })}/>}
      <Action label="Mistake notebook" onPress={()=>router.push('/review' as any)}/>
      <Copy title>Answer review</Copy>
      {receipt.results.map((answer,index)=><AnswerReview key={answer.questionId} answer={answer} index={index}>
        <NotebookActions sprintId={id} questionId={answer.questionId}/>
      </AnswerReview>)}
    </>}
    <Action label="Practice history" onPress={()=>router.replace('/history' as any)}/>
    <Action label="Back to home" onPress={()=>router.replace('/(tabs)')}/>
  </StudyPage></SafeAreaView>;
}
