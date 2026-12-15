import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mkdirSync,renameSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {checker} from './sources.mjs'

const scripts=[
  ['Find the moment','HIGHLIGHT HUNT',754,
   ['Lost a clip in|a long VOD?', 'Chat lit up|at 12:34.', 'Where would|you start?', 'Check the peak.|Watch the lead-in.'],
   ['Paste a Twitch VOD','Find chat spikes','Replay from 12:24'],
   'Lost a clip in a long VOD? Paste a public Twitch replay into ClipSpike and use chat peaks to pick where to watch.'],
  ['The ten-second rewind','EDITING TIP',1308,
   ['Your clip starts|too late.', 'Chat peaks|after the play.', 'Try this cut.|Keep the setup.', 'Give the payoff|some context.'],
   ['Peak at 21:48','Rewind to 21:38','Trim after watching'],
   'Try a ten-second rewind. Chat can react after the play, so check the setup before you trim your Twitch highlight.'],
  ['Raid or highlight?','CHAT DETECTIVE',1685,
   ['Is this a|huge play?', 'Look closer.|It’s a raid.', 'A spike tells you|where to look.', 'Watch the VOD|before you clip.'],
   [],'Raid or highlight? Read the messages and watch the replay before choosing a clip. A busy chat can mean a lot of things.',
   [['river','RAID incoming!'],['nova','hello from the raid'],['pixel','welcome in!'],['host','thank you raiders!']]],
  ['Compare two peaks','HIGHLIGHT HUNT',923,
   ['Two spikes.|One clip slot.', 'Biggest peak|wins? Maybe.', 'Watch both.|Then decide.', 'Pick the clearer|story.'],
   ['Watch the first peak','Check the bigger one','Compare the setups'],
   'Two chat peaks, one clip slot. Watch both and pick the one that makes sense to someone new to the stream.'],
  ['A useful timestamp','TEAM WORKFLOW',552,
   ['Sending a VOD|to your editor?', 'The peak is|at 09:12.', 'Give them|a starting point.', 'Save your editor|the search.'],
   ['Copy the VOD link','Note 09:02','Describe the payoff'],
   'Send your editor the VOD, a timestamp before the reaction and one sentence explaining what happened.'],
  ['Chat knows the punchline','CHAT DETECTIVE',1563,
   ['Why is chat|laughing?', 'You missed|the setup.', 'Find the burst.|Listen back.', 'Start the clip|with the question.'],
   [],'Clipping a joke? Listen for the setup before the chat reaction so a new viewer can follow the punchline.',
   [['river','wait for it'],['nova','he said WHAT'],['pixel','hahaha'],['host','the timing!!']]],
  ['Share a scan','TEAM WORKFLOW',1144,
   ['Found three|clip ideas?', 'Skip the wall|of timestamps.', 'Share the scan|with your team.', 'Let them pick|a favorite.'],
   ['Scan a public VOD','Copy the result URL','Send it to your editor'],
   'Share a ClipSpike result link with your editor to compare candidate Twitch highlights.'],
  ['Check the audio','EDITING TIP',1072,
   ['Hear half|a sentence?', 'Rewind before|the spike.', 'Listen for|a clean start.', 'Cut between|sentences.'],
   ['Jump to 17:42','Play through 17:52','Trim at a pause'],
   'Listen to the first second of your highlight without looking at the screen. If a sentence starts halfway through, rewind.'],
  ['Spot a replay request','CHAT DETECTIVE',1891,
   ['Which moment|needs a replay?', 'Chat just|voted.', 'Go back to|the reaction.', 'See what they|wanted twice.'],
   [],'Look for replay requests near a chat peak, then check the footage before making a highlight.',
   [['river','again please'],['nova','REPLAY'],['pixel','clip that!'],['host','run it back']]]
]
export function tutorial(root,index,force=false) {
  const entry=scripts[index]
  if (!entry) return
  const [title,tag,peak,beats,steps,caption,chat]=entry
  const folder=resolve(root,'exports','tutorials')
  mkdirSync(folder,{recursive:true})
  const code=resolve(folder,'tip-'+(index+1)+'.mp4')
  const lines=beats.map(s=>s.split('|'))
  if (force || !existsSync(code)) {
    const tmp=code+'.'+process.pid+'.mp4'
    execFileSync('python3',[fileURLToPath(new URL('./motion.py',import.meta.url)),tmp],{
      input:JSON.stringify({index,tag,peak,lines,steps,chat}), timeout:150000
    })
    renameSync(tmp,code)
  }
  const draft=['youtube','tiktok','instagram'].map(p=>p+' — '+caption+' Try the free VOD checker '+checker(p)+' #Twitch #StreamerTips #ClipSpike').join('\n\n')
  return {code,title:'ClipSpike · '+title,draft}
}
