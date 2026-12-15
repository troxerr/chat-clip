# ClipSpike VOD ranking evaluation

Keep the top three chat spikes fixed. Use the fourth spike as the baseline and
let the AI propose a single alternative for review. Score whether the swap adds
a clear standalone highlight, leaves the keeper count unchanged, or displaces
one. Review the exact ranges with transcripts and sampled frames. A borderline
clip does not count as a keeper.

## Matched shortlist comparison

Both methods used the same live spikes and Qwen3 4B two-order transcript
comparison. Each method transcribed only the fourth spike and its nominee. The
viewer method ranked distinct Twitch clip creators, then view count. The
reaction method ranked distinct explicit clip requests, then distinct reactions.

| Cohort | Attempted | Completed with both methods | Clear gains from viewer nominations | Clear gains from reaction count |
| --- | ---: | ---: | ---: | ---: |
| Selected repeat VODs | 6 | 5 | 3 | 0 |
| Separate broadcasts | 16 | 8 | 1 | 1 |

Completed passes took 10–22 seconds locally. In the separate batch, seven VODs
returned no public chat and one had no eligible reaction challenger. One of the
selected repeats timed out during the viewer pass and was excluded from the
matched count. The two batches are reported separately because the repeat VODs
were selected using earlier results.

| VOD | Fourth spike, seconds | Viewer nomination | Reaction-count nomination |
| --- | ---: | --- | --- |
| 2955786830 | 1207.5 | Hold | Hold |
| 2953919941 | 14462.5 | Clear gain | Hold |
| 2953718167 | 9922.5 | Clear gain | Weak swap |
| 2949301167 | 97.5 | Clear gain | Borderline swap |
| 2944800592 | 257.5 | Borderline swap | Hold |
| 2942586979 | 4242.5 | Hold | Hold |
| 2949507621 | 15727.5 | Clear gain | Borderline swap |
| 2955148657 | 4842.5 | Hold | Hold |
| 2952102929 | 9202.5 | Hold | Clear gain |
| 2947175198 | 15087.5 | Hold | Hold |
| 2935495874 | 6377.5 | Hold | Weak swap |
| 2949240630 | 13922.5 | Hold | Hold |
| 2951682190 | 9057.5 | Hold | Hold |

The four viewer-only gains and one reaction-only gain are five discordant
outcomes. An exact paired sign test gives a two-sided p-value of 0.375 if the
cases are treated as independent. The selected-repeat cohort and small sample
limit that calculation to a descriptive check.

A separate audit checked whether a fourth-spike range contained a top-three
timestamp. Among 41 distinct completed VOD IDs in the saved benchmark batches
checked, one did. The fourth spike in the original CohhCarnage comparison
(VOD 2955786830) covered 11177.5–11212.5 seconds, including the fixed spike at
11182.5 seconds. Mark that gain as a replacement of overlapping material.
The later matched comparison used a different fourth spike and is listed
at its actual timestamp above. This audit checks point inclusion. The benchmark
now records all four ranges so future runs can also measure overlap between
the full clip windows.

## Missed upgrades

I also reviewed the five VODs in the separate cohort where neither method
promoted a nominee. One reaction-count nominee was a clear missed upgrade:
on VOD 2947175198, Couriway's music recap described him as married to his
favorite artist and he reacted immediately. The fourth spike was ordinary
Minecraft route planning. The reaction nominee spans 965–1002.5 seconds.
Chibidoki's funeral roleplay was borderline because the excerpt cuts away
during the joke. The remaining three VODs had no clear upgrade in either
nominee on the sampled evidence. This review does not change the table's
actual picks. It shows that the comparator can leave a keeper unselected even
when the shortlist supplies one.

An independent transcript check after a paired hold was replayed on all 16
held candidates across both matched cohorts. It promoted two: Couriway's music
recap and CohhCarnage's Broken Sword discovery. Frame and transcript review
supported both as upgrades over the exact fourth spikes. The fallback made no
other promotions. The benchmark's `--recover-independent` option reproduced both
on the frozen ranges with fresh media and transcription in 12–17 seconds, excluding
a new chat scan. One full live repeat timed out in the recovery stage. The 16 new
VODs attempted in the same run produced no usable four-spike comparisons, leaving
fresh keeper lift unverified.

## Live implementation evidence

The benchmark in `tools/benchmark-vod-community.cjs` supports parallel media
preparation, challenger-first early exit, a post-scan deadline, and optional
shortlist and confirmation experiments. The local opt-in VOD checker preview
returns one Twitch review suggestion separately from the three spike picks.
Live POST and cached GET checks reproduced the Tarik and Emongg suggestions in
25 and 14 seconds. A forced ranking timeout returned the original spikes. A
browser check opened the Emongg clip on Twitch and hid the suggestion after
switching to a sample.

The local results support continued evaluation of viewer nominations with
transcript comparison. They leave the production inference runtime, performance
under hosted load, and the size of the keeper gain on fresh scans unverified.

## Editor feedback coverage

The local ClipSpike feedback log was checked for explicit VOD ratings. It
contained 69 clip creation events, of which two were VOD clips. Neither VOD
clip had a matching action, and the log contained no explicit ratings.
Uploads, opens, and deletions do not establish why an editor chose a clip.
No events from this log were counted as keeper or skip labels in this evaluation.

## December 13, 2026 — comparing multiple transcripts

Offline experiment on 40 fresh Twitch broadcasts across 22 categories, one per channel, minutes 30–45. The public top three stayed fixed. Of 37 complete windows, 16 had spike #4 and 11 had a disjoint alternative. Local Whisper transcribed up to four clips together. Qwen3 4B selected in two opposite orders. Only identical challenger wins could replace #4. Seven decisions disagreed, three swapped and one agreed on #4.

One blind assistant review of eight sampled frames and the transcript per clip, with ranks and votes hidden, scored 41 clips. Only clear standalone payoffs counted. Both Keep clips came from the same broadcast, at ranks 4 and 7. Spike #4, either order alone, consensus, and the best possible selection among reviewed candidates each yielded 1/16. One consensus swap improved Skip to Borderline. These judgments are separate from voluntary user ratings.

All 40 summed local timings were under 70 seconds. Median for the 11 comparisons was 16.409 seconds and maximum was 25.905 seconds. This adds separately measured scan and ranking times, excludes offline review and does not measure production latency. Keep #4 in production. Next test whether expanding the candidate pool or shifting clip boundaries increases the number of windows containing a keeper before tuning the model.

Run tools/benchmark-vod-slate.cjs with Node and --scan pool.json scans.jsonl WEBSITE_ROOT, then scans.jsonl results.jsonl, then --review scans.jsonl NEW_DIRECTORY. Use fresh output paths per batch. Grade blind/packets.json before opening key.json or results.jsonl. Keep transcripts and media local.

### Boundary diagnostic

Selected the three borderline fourth spikes and the sole keeper from the same batch. Added 15 seconds at each end within the scan window without crossing any top-three interval. Re-transcribed the expanded clips. With tools/compare-vod-edges.cjs ORIGINAL_DIR EXPANDED_DIR [RETRY_DIR], Qwen3 4B selected the second transcript in all eight calls, extended then original for each of mang0, foolish, scrapie and jay3. Zero stable changes. The longer transcripts brought in unrelated topics or further explanation without a clear new payoff on manual inspection. This targeted, unblinded diagnostic cannot estimate general keeper lift. Next test independent timestamped setup and payoff extraction on a single transcript with a fixed maximum duration, avoiding paired presentation.

### Single-transcript cuts, same 40 VODs

Run node tools/vod-cut.cjs scans.jsonl cuts.jsonl 1800 2700 then node tools/judge-vod-cut.cjs cuts.jsonl votes.jsonl with new output paths. One of 16 fourth spikes overlapped the top three and stayed fixed. Extended the other 15 by up to 15 seconds either side bounded by the window and fixed picks. Whisper supplied segment timestamps. Qwen3 4B chose setup and payoff line numbers in isolation, with zero for no highlight. Required 12–45 seconds including the original spike, one second of lead and two of tail where possible.

12/15 votes selected every line. 13/15 failed timing checks. The two remaining transcripts contained a repetitive vocalization and a disconnected update and salt discussion. A post hoc repeated-word check removed the first on replay. Neither showed a clear new payoff by unblinded transcript inspection. No fresh keeper-rate estimate. Summed local scan, media and inference times were 14.977 s median and 21.391 s maximum across 15, with concurrent media collection and separately timed inference. No live latency claim. Prefer testing new moment sources over more prompt variants on this pool.

### Public clip coverage on the same windows

Run node tools/benchmark-viewer-coverage.cjs scans.jsonl viewers.jsonl for minutes 30–45. Existing nomination lookup, first 50 only, five windows at the cap. Twitch declined pagination. All 37 complete windows returned metadata in at most 270 ms each locally. Of 18 public clips fully in range and clear of the top three, ten were from three windows without any spikes. Among 16 fourth-spike baselines, five had a viewer option and only two had any candidate disjoint from every ranked spike. This uses the existing offset convention and does not verify that each creator was independent of the broadcaster.

Reviewed the highest-view disjoint option per matched VOD using eight frames and transcript with prior rankings known. Foolish board game discussion was unfinished (Skip), mang0 mustache subscription goal sign-off was mildly funny (Borderline). Neither cleared Keep. Replacing both would lose the one existing keeper. This is diagnostic only. Consider testing clip-centered windows for evidence of candidate quality separately from unbiased scan coverage.

### Channel-held-out viewer overlap model

Use node tools/collect-viewer-windows.cjs WEBSITE_ROOT pool.json viewers centered followed by python3 tools/learn-viewer-rank.py DIRECTORY NEW_CSV. Directory contains centered, viewers and scans.jsonl. Collected 48 nonoverlapping 15-minute windows after minute 45 on 26 of the original channels, centered on up to two public clips per broadcast. All local attempts returned within 70 s, 44 complete. Train pairwise regularized logistic regression using within-window scaled score, clip requests, chatter and message rates, duration, keyword and reaction counts. No absolute times or ranks. Positive means overlap of at least half the shorter interval with a public clip. Missing nominations are weak negatives. Only 17 training windows contained both classes before excluding all windows from the evaluated channel. Top three fixed, rank four or lower only.

On 16 eligible centered windows from ten channels viewer matches rose from 2 to 4. Of six swaps, one Jay3 show-and-tell joke gained a Keep and none lost one. Ten unchanged picks ungraded. On 16 original eligible windows both methods matched one public clip. Four swaps lost the only Keep (Foolish) with no gain. Holding #4 on two partially overlapping swaps left both conclusions unchanged. Grades used prior blind scores plus 14 randomized frame/transcript packets with method labels hidden. Channels and aggregate model changes were known, and these were not human ratings. No net keeper gain. Do not ship. Use independent broadcasts and real keeper labels before relying on this proxy.

### Feedback feature audit

Production read-only check December 13 returned zero decisions. No real labels were used. From the repository root run python3 tools/replay-keep-audit.py LIVE50_SCANS_JSONL LIVE50_GRADES_CSV SLATE_FOLDER to replay the earlier 21 and 16 fourth-spike assistant reviews. The offline audit tools/audit-keep.py accepts the private feedback JSON array on stdin and prints aggregate results only. No feedback collection changes.

On 37 distinct VODs across 26 channels only three grades were Keep. Grouped by scan type, score, chatters/minute, requests, duration and third score there were 34 distinct combinations. One combination included both a Keep and Skip on different channels. Give each combination equal weight and predict its Keep fraction, excluding all represented channels and identical combinations from training. Regularized logistic regression scored 0.06615 mean squared error versus 0.06456 for a smoothed training mean (lower is better). Dropping nine borderline reviews gave 0.08825 versus 0.08691. Exploratory keyword count split the conflicting pair but still failed to beat the prior. Too few positives for robust conclusions.

Live records omit channel and clip identifiers. Identical feature groups are not necessarily repeat clips, and live grouping cannot establish generalization across channels. Fourth-only feedback cannot establish the counterfactual quality of a different pick. Require independently graded alternatives for a ranking claim.

### Audio energy diagnostic

Run node tools/vod-audio-benchmark.cjs SCANS_JSONL NEW_OUTPUT on each of the original and viewer-centered sets. This heuristic measures mixed audio, including game and music. Compare 250 ms RMS blocks within five seconds of the spike against the clip median. Require peak rise at least 3 dB above baseline rise, peak within 3 dB of the clip maximum and more sustained loudness than baseline (at least 10% of blocks 6 dB over median). Up to three disjoint alternatives, fixed top three. Rule fixed before matching grades.

Across 32 complete fourth-spike cases, 19 comparisons ran, 12 lacked alternatives or had overlap, one failed media lookup. Summed local scan and audio times all under 70 seconds (max 9.379 s). Three original swaps lost the only keeper. Four viewer-centered swaps added no keeper and lost none. Used existing grades and eight randomized, method-hidden frame/transcript reviews, some recognizable from earlier work. Unchanged centered clips ungraded. Avoid treating mixed volume as a standalone replacement signal.

### Mac sound classifier

Compile swiftc tools/classify-reaction.swift -o /tmp/cs-sound on macOS and pass /tmp/cs-sound as the third argument after input and output to tools/vod-audio-benchmark.cjs. Apple SoundAnalysis v1 on 44.1 kHz mono audio. Peak two-adjacent-window average of laughter, belly laugh, giggling or cheering within seven seconds either side of the spike. Require 0.45 minimum and 0.25 advantage. Validate WAV length separately from classifier window coverage.

Final complete rerun on same 32 windows after fixing midpoint check had 20 comparisons, 12 holds and no failures. Maximum summed local timing 8748 ms. Three swaps in original windows (loltyler1 #7, ray__c #5, scrapie #6), all previously blind graded Skip, displaced two Skips and a Borderline. One original keeper retained. No changes on centered windows, no new grades. Mac-only diagnostic, no demonstrated lift or production latency result.

### Direct supervision from archived blind grades

Run python3 tools/learn-clip-quality.py /tmp REPORT_DIRECTORY NEW_OUTPUT.csv with Pillow, repeat with --holdout and a different output. Development data includes 109 archived samples from 49 distinct matched VODs across 36 channels. Earlier full VOD batches used their own replay eligibility rules. These assistant labels are separate from shared feedback. Logistic regression uses speech density, diversity, punctuation, repetition, reaction words, grayscale motion and contrast. Equal weight per broadcast, fit scaling on training rows, exclude every same-channel or same-VOD row from each prediction. Require 0.10 score lead to replace #4. Only existing extra candidates are scored. Scores are uncalibrated.

Development cross-validation found 11 keepers vs 8 for fourth and 11 viewer-only. Four gains and one loss, concentrated in the Mac cohort. Eleven VODs also offered a reaction candidate. Separate archived complete-chat holdout excluded repeated VODs, retained 14 pairs (13 fifteen-minute and one thirty-minute). Two samples used six frames rather than twelve. One swap, both Skip. All three strategies found two keepers. Of four cases where only one option was a keeper, the model scored the keeper higher twice, even ignoring the margin. No verified lift. Archived evidence excludes live media and inference timing. Do not tune on the holdout.

### Independent paired review

Use tools/blind-quality.py prepare ARCHIVE_ROOT REPORT_DIR PRIVATE_KEY then render PRIVATE_KEY PAGE.html. Keep the key separate and distribute only the page to reviewers. Score each returned file with python3 tools/blind-quality.py score PRIVATE_KEY BALLOT.json. One ballot per independent reviewer. Never import these into production. Exclude a pair if either clip is unavailable. Count disagreement outcomes by dataset, keeping the eight development swaps separate from the single holdout swap. These nine pairs measure the effect of changing a pick, not absolute keeper rates. The existing queue had all 18 audio/video intervals decoded December 13. Twitch replays can expire.

### Prospective local quality run

New 40-VOD pool after excluding 5,413 archive IDs. Freeze channel-excluded development fits with python3 tools/score-quality.py freeze RUN ARCHIVES REPORTS using RUN/pool.json. Run node tools/run-quality.cjs RUN WEBSITE_ROOT then python3 tools/review-quality.py RUN blind. Record shuffled grades in RUN/grades.txt and rerun the review script with an output CSV instead of blind. Keep method and scores hidden until grading.

All 40 returned within 70 seconds locally, two scan errors, one incomplete, 37 complete. Minutes 30–45. Top three verified against the public result. 22 complete windows lacked a fourth. Seven fourth intervals overlapped a fixed clip by 2.5–25 s on recheck, six had a disjoint alternative at #5 or #6. These were excluded from quality scoring. All eight remaining comparisons used the next disjoint spike because no disjoint viewer nomination was returned. Wall time including local chat, retrieval, frames, Whisper and scoring was 17.88 s median, 27.293 s max across comparisons. Two concurrent workers, training offline. No production timing claim.

Frozen 0.10 margin retained all fourth picks. Blind assistant grades on 12 frames and transcript per clip gave no clear fourth Keep and three alternative Keeps (itswill statistics misunderstanding, penta arrest reversal, scrapie overlapping alerts). This suggests a simpler distinct-spike baseline deserves comparison. It does not establish a general rank-five advantage. These outcomes are exploratory and should not be used as a tuning holdout.

### Distinct alternative, 60 additional broadcasts

Repeat the prospective procedure with distinct as the final argument to tools/run-quality.cjs. Excluded 5,453 previously recorded VOD IDs. For each new channel-held-out fit, retain the same coefficients procedure and 0.10 margin. Compare fourth to the first rank 5+ within 1800–2700 seconds disjoint from all four, up to 75 seconds. Also evaluate replacing only fourth picks that touch the interior of a fixed clip. Neither alternative changes the top three. Local two-worker run, not deployed.

60 channels, 60 attempts under 70 seconds, 59 scan results, one error, three incomplete, 56 complete with top three checked. Of those, 44 lacked #4 and two lacked a distinct alternative. Median of ten full comparisons 15.37 s, max 25.884 s. Randomized method-hidden review of 20 transcripts with 12 frames each, prior to joining labels. Fourth and frozen model each 2/10 (boss finisher and sponsored-stream realization). Only AI swap went Borderline to Skip. Always selecting the alternative 0/10. Four overlapping fourth picks (5–20 seconds) included one keeper, leaving the overlap rule at 1/10. A standalone keeper may duplicate part of a top-three moment. Incremental value requires judging both together.

Combined with the prior eight comparable pairs, #4 and AI each 2/18, first distinct alternative 3/18 (three gains and two losses across batches). The prior run required #4 disjoint from top three, and considered viewer picks first, although all eight alternatives were spikes. The prior result motivated this test. The combined count is descriptive only.

### Incremental highlight audit

Rescanned the four overlapping cases from the 60 and used the seven rechecked from the 40. Compared transcripts from all 11 fourth clips with every overlapping top-three interval. Compute the union of covered times, longest contiguous new interval and whether the estimated event is already inside a fixed interval. Six peaks already covered, including one entire fourth interval covered collectively by three picks. Five other clips retained 20–37.5 seconds of new material.

Penta 2956007644 at 2677.5–2700 was a standalone keeper but the fixed interval 2662.5–2697.5 included the same sponsored-stream realization and reaction. The remaining 2.5 seconds added no payoff. Thus the earlier loss under overlap filtering was a standalone grade loss, not a loss of unique highlights. Five covered peaks had disjoint alternatives. None of those five alternatives was a keeper. Three additional comparisons used randomized frames and transcripts after reviewing timing context so were not fully blind. Keep these coverage metrics diagnostic until independent evaluation. No change to production.

### Viewer timestamp validation

Run node tools/check-viewer-offset.cjs VIEWERS_JSONL NEW_OUTPUT_JSONL 15. Used the first eligible 15–60 second public clip per VOD from the viewer coverage sample. Compare the original clip audio to the corresponding VOD across both proposed offset conventions plus eight seconds on each side. Use normalized correlation of 50 ms log-energy blocks. Delta is the best alignment minus the current inferred start. Require correlation at least 0.65 with margin at least 0.15 against positions more than one second away.

All 15 distinct broadcasts matched within one second of videoOffsetSeconds minus duration (median absolute deviation from the inferred start 0.50 s). This validates the offset convention for this GraphQL sample. Leave nomination timing unchanged. No keeper or latency claim.

### Semantic transcript replay

Run python3 tools/semantic-quality.py /tmp REPORT_DIRECTORY NEW_OUTPUT.csv with local Ollama all-minilm:22m. Fit a direction between mean Skip/Borderline and Keep transcript embeddings using the 49 development VODs, excluding every same-channel or same-VOD training example per prediction. Score higher dot product first with ties falling back to fourth. No grade, rank or channel input to the embedding. This measures similarity to graded transcripts, not comprehension of story structure.

Development 8/49 versus 8 fourth and 11 viewer. On 14 archived viewer holdout pairs 2/14 for all three. On 18 spike pairs from the later 100 broadcasts, 3/18 semantic, 2/18 fourth and 3/18 first distinct alternative. Only those 18 had paired evidence in the 100, and the two batches had different eligibility rules. Across the 32 nontraining pairs, four gains, three losses and 18 changes vs fourth. All four discordant viewer pairs picked the viewer. In the spike sets the model missed a Penta alternative but retained a Penta fourth whose payoff was already in the fixed picks. No clear incremental value versus taking the alternative. Previously seen assistant grades, not a fresh prospective experiment.

Local first embedding request 26.538 s, remaining 80 at most 387 ms, overall median 25 ms. Includes only embedding requests and vector validation, excludes Twitch, transcription and training. No live speed claim.

### Local MiniLM event descriptions

Run python3 tools/semantic-events.py /tmp REPORT_DIRECTORY NEW_CSV PHASE with dev, test or slate. Fixed eight positive and eight negative descriptions before scoring. For each 48-word span take the closest positive cosine minus closest negative cosine, then the maximum over spans. Replace fourth only with a positive score at least .05 higher. Uses archived transcripts and no grades for selection.

Development 13/49 vs fourth 8 and viewer 11. Separate previously reviewed VODs: viewer pairs 1/14 vs fourth 2, distinct spike pairs 3/18 vs fourth 2, slate 1/11 vs fourth 1. Combined nondevelopment 5/43 for model, fourth and default alternative. 14 model swaps, two gains and two losses. The Penta fourth loss duplicates a top-three moment per timestamp audit. Excluding that known duplicate alone leaves a one-keeper edge vs fourth but overlap of other keepers has not been exhaustively checked. No prospective or independent human validation. Median pair embedding and scoring 48.5 ms on test after anchor encoding, excluding media preparation. Do not use development gains as launch evidence.

### Independent editorial scoring with Qwen3.5 4B

Run python3 tools/editorial-score.py /tmp REPORT_DIRECTORY NEW_CSV and repeat with a separate output and --reverse. Use one stateless Ollama request per transcript, no rank or counterpart visible. A single integer rates the completeness and payoff of the moment. Only replace when the challenger scores at least 3 of 4 and outranks the fourth. Errors and ties hold. First structured format attempt failed HTTP 501. The tested prompt requests a single digit instead.

On 18 previously graded spike pairs, 4 model keeps vs 2 fourth and 3 alternative. On 14 viewer pairs 4 vs 2 and 2. Overall 15 swaps, 5 gains, one loss, including the known duplicate Penta baseline. All 64 scores and 32 selections repeated identically with reversed request order. Paired two-sided exact sign test on 5 vs 1 gives p=0.219 assuming independent pairs. This repeatedly inspected set includes recurring channels. Neither the direction nor the effect size is independently confirmed. The estimated 30.422 s maximum on 18 spike pairs adds 1st-run inference to previously measured local scan and media times. No full timing for the viewer pairs. Warm model after a synthetic probe, median inference 1.892 s per pair.

For prospective local validation use node tools/run-quality.cjs RUN WEBSITE_ROOT editorial, preserving the same rubric. This mode prefers disjoint viewer candidates then the next distinct spike, including fourth spikes overlapping fixed clips. Record these eligibility differences. Compare against each source separately and measure actual end-to-end timings. No production change.

### Qwen3.5 editorial pass on fresh VODs

60 new broadcasts from 60 channels across 33 categories after excluding 5,513 previously observed IDs. Local website scanner on minutes 30–45 with two concurrent workers, unchanged independent scoring and minimum 3 plus strict lead. Top three matched public results on all 59 returned scans. One error, three incomplete, 56 complete. Of these 34 lacked a fourth, three had no alternative and one pair had incomplete media evidence and fell back to fourth. All attempts returned under 70 s (max 35.109 s). The 18 scored pairs took median 19.211 s, max 34.333 s including media, frame extraction, transcription and scoring. Local only.

36 shuffled, method-hidden assistant grades using transcripts and 12 frames before joining scores. Qwen changed six, gained one clear keeper (RTGame hospital valley) and lost none. 4/18 versus fourth 3/18 and always challenger 2/18. Viewer subset 1/4 model, 0/4 baseline, 2/4 alternative. Spike subset 3/14 model and baseline, 0/14 alternative. The post hoc viewer-first fallback to fourth scores 5/18. Two retained fourth keepers have peaks covered by the top three. These are standalone judgments and do not establish additional unique keepers on those windows. One discordant keeper pair is insufficient launch evidence.

### Prospective viewer-first comparison

Run tools/run-quality.cjs with viewer-test mode. Select one 900 s window per broadcast from candidate windows centered on public clips (first 50 returned), maximizing the number of nonoverlapping 10–75 s viewer intervals, earliest start on ties. The viewer pick must clear all four spikes. Keep the independent Qwen3.5 prompt and threshold unchanged. This is an enriched cohort, not ordinary scan coverage.

53 fresh broadcasts from 53 channels in 35 categories. Ten lacked a qualifying window, 43 scans finished locally under 70 s with fixed top three verified, four incomplete and 39 complete. Of those, 19 lacked a fourth and eight lacked an eligible disjoint nomination. Twelve comparisons had both transcripts and frames, median 1.858 s through nomination versus 19.957 s for full workflow, maximum 29.504 s. Review frame sampling included. No live timing inference.

Method-hidden assistant grades froze before joining scores. Qwen and spike #4 each 2/12, viewer-first 0/12. Three Qwen swaps with no additional Keep. One retained keeper had zero new seconds across the union of the fixed clips. Across this and the earlier fresh 60, 30 scored pairs from 20 channels gave 6 Qwen vs 5 fourth and 5 viewer-first. Just 16 pairs had viewer candidates, with 3 vs 2 vs 2. The one gain over fourth came from the prior batch. These are standalone grades and pooled descriptive counts with different sampling designs. Independent confirmation of a reliable gain remains absent.

### Laughter outside ranked clips — December 13, 2026

Retrospective discovery on the 30 scored editorial windows. The default four-viewer rule found zero new clips on 25 complete replays. A separate replay with two viewers and adjusted score ≥2 had 26 complete windows and four incomplete windows excluded. These replay sets can differ. Run tools/laughter-candidate.cjs with web checkout, new output directory, --relaxed and the two editorial source directories. Top three unchanged, fourth boundaries checked against the archive. Every ranked interval and the previous challenger blocked. The detector uses 10 seconds of distinct laughter chatters discounted by the preceding 30 seconds, with 20 seconds of lead-in and 15 seconds after burst onset.

The 16 new candidates (12 two-viewer, four three-viewer) received shuffled assistant review using frame sheets and transcripts before linking scores. One Keep, three Borderline, 12 Skip. Archived fourth grades retained. Local qwen3.5:4b scored each new transcript independently. Replace fourth only at ≥3 and strictly above the archived fourth score. Three replacements, all scored 3 against 0. Two Skip to Skip, one Skip to Keep (2955792119 at 1978s, promotion joke). Ten no-candidate windows retained fourth. Overall 6/26 Keep versus 5/26 for fourth and 5/26 for the previous editorial policy on these same rows. No lost Keep. This is one discordant win on reused data after relaxing the threshold, with no human validation or live latency measurement. Freeze the policy before testing new broadcasts. Do not deploy on these results.

### Fresh laughter holdout — 51 channels

Ran tools/run-quality.cjs in laughter mode on an unseen December archive per channel at 1800–2700 seconds. Two local workers. Attached findMoment to the detector in the benchmark process for a single chat fetch, excluding every ranked spike. No archived challenger existed to exclude. Fixed two-viewer and score-two minimum, Qwen challenger ≥3 and strictly above fourth, 68-second fallback. Local measurement includes review frame creation. 48 complete and fixed under 70 seconds, two incomplete and one scan error. 33 complete lacked a fourth and seven lacked a challenger. Eight scored in 13.543–23.241 seconds. Only those 16 clips were graded from shuffled frames and transcripts by the assistant.

Fourth 1/8, laughter alone 1/8, Qwen 0/8. Three switches lost one keeper and gained none. Sajam voice actor joke scored 1 against 3 for routine roster discussion. The8bitdrummer alert payoff tied 4–4 and stayed unselected. Combined with exploratory data the previous one-keeper advantage disappeared. Do not ship. Investigate whether direct comparison of setup and payoff can separate close candidates on a development set before another holdout. No production latency or human ratings inferred.

### Direct setup and payoff comparison

tools/compare-payoff.py replayed 38 frozen transcript pairs from the 8 laughter, 18 editorial and 12 viewer cases. Local Qwen3.5 4B saw a JSON list at temperature zero, then the reversed list. Vote 1 chooses first, 2 second, 0 neither/tie. Switch only when the challenger wins in both orders. All 76 calls returned valid digits. Across 38 pairs, 31 returned first twice, four abstained twice and three chose first then abstained. Zero second-position votes. Thus no stable winner and all 38 held fourth by fallback. Fourth, independent scoring and guarded comparison each kept 6/38, while 9 pairs contained a keeper. Median inference for both calls 2.979 s, maximum 4.640 s excluding acquisition and transcription. These are reused assistant grades. Reject this prompt and encoding even though latency is low. Future comparisons should first pass controlled position and abstention checks before using real VODs.

### Payoff evidence controls and replay

tools/payoff-controls.py uses four synthetic clear highlights versus weak alternatives and two weak pairs in both orders. All six cases must pass. Qwen3.5 4B digit votes passed 1/6, bare color labels 2/6. Structured output returned HTTP errors on this installation. Qwen3 4B with a constrained color enum selected first twice in all six. Asking Qwen3.5 4B for an unconstrained JSON object with payoff quotes, stripping a Markdown code fence and checking the selected quote against the winning transcript passed 6/6.

tools/compare-payoff.py with freequotes on eight reused laughter pairs then produced 16 effective abstentions, no exceptions, 6.796–11.947 seconds per pair for inference alone. A missing or nonverbatim winning quote counts as abstention, so this audit cannot distinguish refused votes from rejected evidence. Fourth 1/8, independent scores 0/8, guarded quote comparison 1/8 entirely by fallback. Both real keeper pairs failed to yield any validated selection. Synthetic success did not transfer. Retain the controls as a smoke test, exclude this rule from production.

### Incremental value of the fourth clip

Read-only live monitor still at zero Keep and zero Skip. Run python3 tools/unique-payoff.py REPORTS NEW_CSV to replay the 38 paired assistant grades. Alternatives were disjoint by construction. Re-fetched four complete windows whose fourth was a Keep overlapping fixed clips, matched fourth boundaries and transcribed five intersecting fixed intervals. Post-hoc assessment with methods known. Frostprime account reveal and Day9 mouse joke repeated fixed payoffs. Itswill shared the reaction but trigger unclear. Sajam added the actor context to the same joke. Any uncovered Keep is provisionally distinct by time only.

Counting distinct moments alone, fourth 2, independent Qwen 3, challenger 3, covered-peak replacement 3, covered-peak replacement plus Qwen elsewhere 4. Crediting better setup and the uncertain case raises fourth to 4, Qwen to 4, covered-peak replacement to 4 and combined stays 4. Thus even the apparent two-keeper improvement disappears under reasonable grading. Standalone combined is 4 vs 6 fourth. Distinguish a genuinely new moment from a better edit of the same one in future paired reviews. Require both more new keepers and no loss of standalone keepers on unseen data before recommending rollout.
