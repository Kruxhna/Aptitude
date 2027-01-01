import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAccessibility } from '../../services/AccessibilityProvider';

export function StudyPage({children}: React.PropsWithChildren) {
  const { colors } = useAccessibility();
  return <ScrollView style={{backgroundColor:colors.backgroundSoft}} contentContainerStyle={styles.page}>
    {children}
  </ScrollView>;
}

export function Card({children}: React.PropsWithChildren) {
  const { colors } = useAccessibility();
  return <View style={[styles.card,{backgroundColor:colors.background,borderColor:colors.border}]}>{children}</View>;
}

export function Copy({children, title, muted}: React.PropsWithChildren<{title?: boolean; muted?: boolean}>) {
  const { colors, fontFamily } = useAccessibility();
  return <Text accessibilityRole={title?'header':undefined} style={[
    styles.text, title && styles.title, {fontFamily, color:muted?colors.textSecondary:colors.text},
  ]}>{children}</Text>;
}

export function Action({label,onPress,disabled}: {label:string; onPress:()=>void; disabled?:boolean}) {
  const {colors, fontFamily} = useAccessibility();
  return <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled}
    style={({pressed})=>[styles.action,{backgroundColor:pressed?colors.backgroundSelected:colors.backgroundElement, opacity:disabled?0.6:1}]}>
    <Text style={{fontFamily,fontSize:16,fontWeight:'700',textAlign:'center',color:colors.text}}>{label}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  page:{padding:16,gap:14,paddingBottom:64,width:'100%',maxWidth:680,alignSelf:'center'},
  card:{borderWidth:1,borderRadius:20,padding:16,gap:12},
  text:{fontSize:16,lineHeight:24}, title:{fontWeight:'700',fontSize:21,lineHeight:28},
  action:{padding:12,borderRadius:14,justifyContent:'center',minHeight:48},
});
