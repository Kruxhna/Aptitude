import React from 'react';
import { render, screen } from '@testing-library/react-native';
import History from '../history';
import Results from '../sprint/results';
import { study } from '../../services/study';
jest.mock('expo-router',()=>({useRouter:()=>({}),useLocalSearchParams:()=>({sprintId:'saved'})}));
jest.mock('../../stores/useUserStore',()=>({useUserStore:()=> 'learner'}));
jest.mock('../../services/study',()=>({study:{history:jest.fn(),receipt:jest.fn()}}));
jest.mock('../../api',()=>({resolveAssetUrl:(path:string)=>path}));
jest.mock('../../services/AccessibilityProvider',()=>({useAccessibility:()=>({colors:{}})}));

test('unverified attempts cannot show current answers',async()=>{
  (study.history as jest.Mock).mockResolvedValue({items:[{_id:'old',verified:false}],nextCursor:null});
  await render(<History/>);
  expect(await screen.findByText(/Unverified/)).toBeTruthy();
  expect(screen.queryByText('Review answers')).toBeNull();
});
test('reopens original choices and distinguishes a skip from a timeout',async()=>{
  const original={type:'mcq',text:'Find x',activeMs:1000,options:['2','105','110','115'],correctAnswer:2,explanation:'Original solution'};
  (study.receipt as jest.Mock).mockResolvedValue({mode:'learn',streak:{current:1},totalQuestions:2,totalCorrect:0,accuracy:0,
    results:[{...original,questionId:'a',userAnswer:'SKIPPED'},{...original,questionId:'b',userAnswer:null,type:'numerical'}]});
  await render(<Results/>);
  expect(await screen.findByText('C · 110')).toBeTruthy();
  expect(screen.getByText('Your answer: Skipped')).toBeTruthy();
  expect(screen.getByText('Your answer: Timed out')).toBeTruthy();
  expect(screen.getAllByText('Original solution')).toHaveLength(2);
  expect(study.receipt).toHaveBeenCalledWith('saved');
});
