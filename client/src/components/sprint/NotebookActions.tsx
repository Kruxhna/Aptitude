import React, { useState } from 'react';
import { study, type NotebookEntry } from '../../services/study';
import { Action, Copy } from './StudyUI';

const tags = ['concept gap','calculation','misread','ran out of time'];
export function NotebookActions({sprintId,questionId}:{sprintId:string;questionId:string}) {
  const [busy,setBusy] = useState(false);
  const [open,setOpen] = useState(false);
  const [confirm,setConfirm] = useState(false);
  const [entry,setEntry] = useState<NotebookEntry>();
  const [error,setError] = useState(false);
  async function change(patch:Parameters<typeof study.edit>[2]) {
    setBusy(true);
    setError(false);
    try {
      setEntry(await study.edit(sprintId,questionId,patch));
      setConfirm(false);
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <>
    <Action label={entry?.saved?'Remove bookmark':'Save for later'} disabled={busy} onPress={()=>change({saved:!entry?.saved})}/>
    <Action label={open?'Close notes':entry?.tag || 'Add a tag or report'} onPress={()=>setOpen(!open)}/>
    {open && <>
      <Copy muted>What tripped you up?</Copy>
      {tags.map(tag=><Action key={tag} label={tag+(entry?.tag===tag?' ✓':'')} disabled={busy} onPress={()=>change({tag})}/>)}
      {entry?.reported ? <Copy>Reported · Hidden from future practice</Copy>
        : confirm ? <>
          <Copy>Hide this question from future practice? It will remain in history.</Copy>
          <Action label="Report and hide" disabled={busy} onPress={()=>change({reported:true})}/>
          <Action label="Cancel" onPress={()=>setConfirm(false)}/>
        </> : <Action label="Report question" onPress={()=>setConfirm(true)}/>}
    </>}
    {error && <Copy>Couldn’t save. Try again.</Copy>}
  </>;
}
