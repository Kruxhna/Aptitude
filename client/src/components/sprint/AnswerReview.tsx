import React, { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { resolveAssetUrl } from '../../api';
import type { Answer } from '../../services/study';
import { Action, Card, Copy } from './StudyUI';

function Diagram({path,label}:{path:string;label:string}) {
  const [large,setLarge] = useState(false);
  const [failed,setFailed] = useState(false);
  if(failed) return <Action label="Diagram unavailable. Retry" onPress={()=>setFailed(false)}/>;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint="Toggle enlarged diagram"
    onPress={()=>setLarge(v=>!v)}>
    <Image resizeMode="contain" source={{uri:resolveAssetUrl(path)}} onError={()=>setFailed(true)}
      style={{width:'100%',height:large?300:132,backgroundColor:'#fff',borderRadius:12}}/>
  </Pressable>;
}

function choice(a:Answer,value:Answer['userAnswer']) {
  if (value===null) return 'Timed out';
  if (value==='SKIPPED') return 'Skipped';
  if (a.type==='numerical') return String(value);
  const letter = String.fromCharCode(65+Number(value));
  return a.type==='spatial'?letter:letter+' · '+a.options?.[Number(value)];
}

export function AnswerReview({answer:a,index,children}:React.PropsWithChildren<{answer:Answer;index:number}>) {
  const outcome = a.correct?'Correct':a.userAnswer===null?'Timed out':a.userAnswer==='SKIPPED'?'Skipped':'Incorrect';
  return <Card>
    <Copy muted>{index+1} · {outcome} · {(a.activeMs/1000).toFixed(1)} s</Copy>
    <Copy title>{a.text}</Copy>
    {a.imagePath && <Diagram label="Question diagram" path={a.imagePath}/>}
    {a.type==='spatial' ? <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',rowGap:12}}>
      {a.imageOptions?.map((path,i)=><View key={i} style={{width:'48%'}}>
        <Diagram path={path} label={'Option '+choice(a,i)}/><Copy>{choice(a,i)}</Copy>
      </View>)}
    </View> : a.type==='mcq' && a.options?.map((_,i)=><Copy key={i}>{choice(a,i)}</Copy>)}
    <Copy>Your answer: {choice(a,a.userAnswer)}</Copy>
    <Copy>Correct answer: {choice(a,a.correctAnswer)}</Copy>
    {!!a.wrongAnswerExplanation && <Copy muted>{a.wrongAnswerExplanation}</Copy>}
    <Copy>{a.explanation}</Copy>
    {children}
  </Card>;
}
