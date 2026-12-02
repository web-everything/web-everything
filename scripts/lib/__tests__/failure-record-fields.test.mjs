import { describe, expect, it } from 'vitest';
import { normalizeFailingTests, toPrFields, validFindings, validPr } from '../failure-record-fields.mjs';

// Serialization contract only; producer-specific normalization is tested separately.
// Until FAILURE-RECORD-VECTOR-PARITY lands this literal has no cross-repository parity guard.
const FRF_V1 =
// FRF-V1-BEGIN
[
  {"name":"positive","kind":"pr","value":7000,"ok":true},
  {"name":"safe-max","kind":"pr","value":9007199254740991,"ok":true},
  {"name":"unsafe","kind":"pr","value":9007199254740992,"ok":false},
  {"name":"zero","kind":"pr","value":0,"ok":false},
  {"name":"negative","kind":"pr","value":-1,"ok":false},
  {"name":"fraction","kind":"pr","value":1.5,"ok":false},
  {"name":"string","kind":"pr","value":"7","ok":false},
  {"name":"null","kind":"pr","value":null,"ok":false},
  {"name":"card","kind":"pr","value":{"pr":"none","card":"a"},"ok":true},
  {"name":"missing-card","kind":"pr","value":{"pr":"none"},"ok":false},
  {"name":"card-64","kind":"pr","value":{"pr":"none","card":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"ok":true},
  {"name":"card-65","kind":"pr","value":{"pr":"none","card":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"ok":false},
  {"name":"card-newline","kind":"pr","value":{"pr":"none","card":"a\nb"},"ok":false},
  {"name":"card-dot","kind":"pr","value":{"pr":"none","card":".a"},"ok":false},
  {"name":"card-dash","kind":"pr","value":{"pr":"none","card":"-a"},"ok":false},
  {"name":"none","kind":"findings","value":"none","ok":true},
  {"name":"location","kind":"findings","value":["a.mjs:1"],"ok":true},
  {"name":"esc","kind":"findings","value":["\u001b[2Ja.mjs:1"],"ok":false},
  {"name":"nul","kind":"findings","value":["a\u0000.mjs:1"],"ok":false},
  {"name":"del","kind":"findings","value":["a\u007f.mjs:1"],"ok":false},
  {"name":"backslash-traversal","kind":"findings","value":["a\\..\\b.mjs:1"],"ok":false},
  {"name":"backslash","kind":"findings","value":["a\\b.mjs:1"],"ok":false},
  {"name":"bidi-override","kind":"findings","value":["a\u202eb.mjs:1"],"ok":false},
  {"name":"space","kind":"findings","value":["a b.mjs:1"],"ok":false},
  {"name":"tilde","kind":"findings","value":["~/x.mjs:1"],"ok":false},
  {"name":"ok-path","kind":"findings","value":["scripts/lib/a-b_c.test.mjs:12"],"ok":true},
  {"name":"unlocated-3","kind":"findings","value":["unlocated#3"],"ok":true},
  {"name":"unlocated","kind":"findings","value":["unlocated#2"],"ok":true},
  {"name":"empty","kind":"findings","value":[],"ok":false},
  {"name":"missing-line","kind":"findings","value":["a.mjs"],"ok":false},
  {"name":"zero-line","kind":"findings","value":["a.mjs:0"],"ok":false},
  {"name":"leading-zero","kind":"findings","value":["a.mjs:01"],"ok":false},
  {"name":"absolute","kind":"findings","value":["/abs.mjs:1"],"ok":false},
  {"name":"traversal","kind":"findings","value":["../x.mjs:1"],"ok":false},
  {"name":"traversal-segment","kind":"findings","value":["a/../b.mjs:1"],"ok":false},
  {"name":"whitespace","kind":"findings","value":["a b.mjs:1"],"ok":false},
  {"name":"duplicate","kind":"findings","value":["a.mjs:1","a.mjs:1"],"ok":false},
  {"name":"cap-200","kind":"findings","value":["unlocated#1","unlocated#2","unlocated#3","unlocated#4","unlocated#5","unlocated#6","unlocated#7","unlocated#8","unlocated#9","unlocated#10","unlocated#11","unlocated#12","unlocated#13","unlocated#14","unlocated#15","unlocated#16","unlocated#17","unlocated#18","unlocated#19","unlocated#20","unlocated#21","unlocated#22","unlocated#23","unlocated#24","unlocated#25","unlocated#26","unlocated#27","unlocated#28","unlocated#29","unlocated#30","unlocated#31","unlocated#32","unlocated#33","unlocated#34","unlocated#35","unlocated#36","unlocated#37","unlocated#38","unlocated#39","unlocated#40","unlocated#41","unlocated#42","unlocated#43","unlocated#44","unlocated#45","unlocated#46","unlocated#47","unlocated#48","unlocated#49","unlocated#50","unlocated#51","unlocated#52","unlocated#53","unlocated#54","unlocated#55","unlocated#56","unlocated#57","unlocated#58","unlocated#59","unlocated#60","unlocated#61","unlocated#62","unlocated#63","unlocated#64","unlocated#65","unlocated#66","unlocated#67","unlocated#68","unlocated#69","unlocated#70","unlocated#71","unlocated#72","unlocated#73","unlocated#74","unlocated#75","unlocated#76","unlocated#77","unlocated#78","unlocated#79","unlocated#80","unlocated#81","unlocated#82","unlocated#83","unlocated#84","unlocated#85","unlocated#86","unlocated#87","unlocated#88","unlocated#89","unlocated#90","unlocated#91","unlocated#92","unlocated#93","unlocated#94","unlocated#95","unlocated#96","unlocated#97","unlocated#98","unlocated#99","unlocated#100","unlocated#101","unlocated#102","unlocated#103","unlocated#104","unlocated#105","unlocated#106","unlocated#107","unlocated#108","unlocated#109","unlocated#110","unlocated#111","unlocated#112","unlocated#113","unlocated#114","unlocated#115","unlocated#116","unlocated#117","unlocated#118","unlocated#119","unlocated#120","unlocated#121","unlocated#122","unlocated#123","unlocated#124","unlocated#125","unlocated#126","unlocated#127","unlocated#128","unlocated#129","unlocated#130","unlocated#131","unlocated#132","unlocated#133","unlocated#134","unlocated#135","unlocated#136","unlocated#137","unlocated#138","unlocated#139","unlocated#140","unlocated#141","unlocated#142","unlocated#143","unlocated#144","unlocated#145","unlocated#146","unlocated#147","unlocated#148","unlocated#149","unlocated#150","unlocated#151","unlocated#152","unlocated#153","unlocated#154","unlocated#155","unlocated#156","unlocated#157","unlocated#158","unlocated#159","unlocated#160","unlocated#161","unlocated#162","unlocated#163","unlocated#164","unlocated#165","unlocated#166","unlocated#167","unlocated#168","unlocated#169","unlocated#170","unlocated#171","unlocated#172","unlocated#173","unlocated#174","unlocated#175","unlocated#176","unlocated#177","unlocated#178","unlocated#179","unlocated#180","unlocated#181","unlocated#182","unlocated#183","unlocated#184","unlocated#185","unlocated#186","unlocated#187","unlocated#188","unlocated#189","unlocated#190","unlocated#191","unlocated#192","unlocated#193","unlocated#194","unlocated#195","unlocated#196","unlocated#197","unlocated#198","unlocated#199","unlocated#200"],"ok":true},
  {"name":"cap-201","kind":"findings","value":["unlocated#1","unlocated#2","unlocated#3","unlocated#4","unlocated#5","unlocated#6","unlocated#7","unlocated#8","unlocated#9","unlocated#10","unlocated#11","unlocated#12","unlocated#13","unlocated#14","unlocated#15","unlocated#16","unlocated#17","unlocated#18","unlocated#19","unlocated#20","unlocated#21","unlocated#22","unlocated#23","unlocated#24","unlocated#25","unlocated#26","unlocated#27","unlocated#28","unlocated#29","unlocated#30","unlocated#31","unlocated#32","unlocated#33","unlocated#34","unlocated#35","unlocated#36","unlocated#37","unlocated#38","unlocated#39","unlocated#40","unlocated#41","unlocated#42","unlocated#43","unlocated#44","unlocated#45","unlocated#46","unlocated#47","unlocated#48","unlocated#49","unlocated#50","unlocated#51","unlocated#52","unlocated#53","unlocated#54","unlocated#55","unlocated#56","unlocated#57","unlocated#58","unlocated#59","unlocated#60","unlocated#61","unlocated#62","unlocated#63","unlocated#64","unlocated#65","unlocated#66","unlocated#67","unlocated#68","unlocated#69","unlocated#70","unlocated#71","unlocated#72","unlocated#73","unlocated#74","unlocated#75","unlocated#76","unlocated#77","unlocated#78","unlocated#79","unlocated#80","unlocated#81","unlocated#82","unlocated#83","unlocated#84","unlocated#85","unlocated#86","unlocated#87","unlocated#88","unlocated#89","unlocated#90","unlocated#91","unlocated#92","unlocated#93","unlocated#94","unlocated#95","unlocated#96","unlocated#97","unlocated#98","unlocated#99","unlocated#100","unlocated#101","unlocated#102","unlocated#103","unlocated#104","unlocated#105","unlocated#106","unlocated#107","unlocated#108","unlocated#109","unlocated#110","unlocated#111","unlocated#112","unlocated#113","unlocated#114","unlocated#115","unlocated#116","unlocated#117","unlocated#118","unlocated#119","unlocated#120","unlocated#121","unlocated#122","unlocated#123","unlocated#124","unlocated#125","unlocated#126","unlocated#127","unlocated#128","unlocated#129","unlocated#130","unlocated#131","unlocated#132","unlocated#133","unlocated#134","unlocated#135","unlocated#136","unlocated#137","unlocated#138","unlocated#139","unlocated#140","unlocated#141","unlocated#142","unlocated#143","unlocated#144","unlocated#145","unlocated#146","unlocated#147","unlocated#148","unlocated#149","unlocated#150","unlocated#151","unlocated#152","unlocated#153","unlocated#154","unlocated#155","unlocated#156","unlocated#157","unlocated#158","unlocated#159","unlocated#160","unlocated#161","unlocated#162","unlocated#163","unlocated#164","unlocated#165","unlocated#166","unlocated#167","unlocated#168","unlocated#169","unlocated#170","unlocated#171","unlocated#172","unlocated#173","unlocated#174","unlocated#175","unlocated#176","unlocated#177","unlocated#178","unlocated#179","unlocated#180","unlocated#181","unlocated#182","unlocated#183","unlocated#184","unlocated#185","unlocated#186","unlocated#187","unlocated#188","unlocated#189","unlocated#190","unlocated#191","unlocated#192","unlocated#193","unlocated#194","unlocated#195","unlocated#196","unlocated#197","unlocated#198","unlocated#199","unlocated#200","unlocated#201"],"ok":false},
  {"name":"dash-prefix","kind":"findings","value":["-a.mjs:1"],"ok":false},
  {"name":"dots-prefix","kind":"findings","value":["..a.mjs:1"],"ok":false},
  {"name":"embedded-colon","kind":"findings","value":["a:b.mjs:1"],"ok":false},
  {"name":"column","kind":"findings","value":["a.mjs:1:2"],"ok":false},
  {"name":"unlocated-zero","kind":"findings","value":["unlocated#0"],"ok":false},
  {"name":"unlocated-leading-zero","kind":"findings","value":["unlocated#01"],"ok":false},
  {"name":"unlocated-missing","kind":"findings","value":["unlocated#"],"ok":false},
  {"name":"unlocated-suffix","kind":"findings","value":["unlocated#1x"],"ok":false},
  {"name":"line-10","kind":"findings","value":["a.mjs:10"],"ok":true},
  {"name":"unlocated-10","kind":"findings","value":["unlocated#10"],"ok":true},
  {"name":"dots-directory","kind":"findings","value":["..a/b.mjs:1"],"ok":false},
  {"name":"internal-dots","kind":"findings","value":["a..b.mjs:1"],"ok":true},
  {"name":"total","kind":"findings","value":["a.mjs:1"],"ok":true,"meta":{"total":1}},
  {"name":"total-false","kind":"findings","value":["a.mjs:1"],"ok":true,"meta":{"total":1,"truncated":false}},
  {"name":"dedup","kind":"findings","value":["a.mjs:1"],"ok":true,"meta":{"total":2}},
  {"name":"dedup-false","kind":"findings","value":["a.mjs:1"],"ok":true,"meta":{"total":2,"truncated":false}},
  {"name":"false-cut","kind":"findings","value":["a.mjs:1"],"ok":false,"meta":{"total":2,"truncated":true}},
  {"name":"real-cut","kind":"findings","value":["unlocated#1","unlocated#2","unlocated#3","unlocated#4","unlocated#5","unlocated#6","unlocated#7","unlocated#8","unlocated#9","unlocated#10","unlocated#11","unlocated#12","unlocated#13","unlocated#14","unlocated#15","unlocated#16","unlocated#17","unlocated#18","unlocated#19","unlocated#20","unlocated#21","unlocated#22","unlocated#23","unlocated#24","unlocated#25","unlocated#26","unlocated#27","unlocated#28","unlocated#29","unlocated#30","unlocated#31","unlocated#32","unlocated#33","unlocated#34","unlocated#35","unlocated#36","unlocated#37","unlocated#38","unlocated#39","unlocated#40","unlocated#41","unlocated#42","unlocated#43","unlocated#44","unlocated#45","unlocated#46","unlocated#47","unlocated#48","unlocated#49","unlocated#50","unlocated#51","unlocated#52","unlocated#53","unlocated#54","unlocated#55","unlocated#56","unlocated#57","unlocated#58","unlocated#59","unlocated#60","unlocated#61","unlocated#62","unlocated#63","unlocated#64","unlocated#65","unlocated#66","unlocated#67","unlocated#68","unlocated#69","unlocated#70","unlocated#71","unlocated#72","unlocated#73","unlocated#74","unlocated#75","unlocated#76","unlocated#77","unlocated#78","unlocated#79","unlocated#80","unlocated#81","unlocated#82","unlocated#83","unlocated#84","unlocated#85","unlocated#86","unlocated#87","unlocated#88","unlocated#89","unlocated#90","unlocated#91","unlocated#92","unlocated#93","unlocated#94","unlocated#95","unlocated#96","unlocated#97","unlocated#98","unlocated#99","unlocated#100","unlocated#101","unlocated#102","unlocated#103","unlocated#104","unlocated#105","unlocated#106","unlocated#107","unlocated#108","unlocated#109","unlocated#110","unlocated#111","unlocated#112","unlocated#113","unlocated#114","unlocated#115","unlocated#116","unlocated#117","unlocated#118","unlocated#119","unlocated#120","unlocated#121","unlocated#122","unlocated#123","unlocated#124","unlocated#125","unlocated#126","unlocated#127","unlocated#128","unlocated#129","unlocated#130","unlocated#131","unlocated#132","unlocated#133","unlocated#134","unlocated#135","unlocated#136","unlocated#137","unlocated#138","unlocated#139","unlocated#140","unlocated#141","unlocated#142","unlocated#143","unlocated#144","unlocated#145","unlocated#146","unlocated#147","unlocated#148","unlocated#149","unlocated#150","unlocated#151","unlocated#152","unlocated#153","unlocated#154","unlocated#155","unlocated#156","unlocated#157","unlocated#158","unlocated#159","unlocated#160","unlocated#161","unlocated#162","unlocated#163","unlocated#164","unlocated#165","unlocated#166","unlocated#167","unlocated#168","unlocated#169","unlocated#170","unlocated#171","unlocated#172","unlocated#173","unlocated#174","unlocated#175","unlocated#176","unlocated#177","unlocated#178","unlocated#179","unlocated#180","unlocated#181","unlocated#182","unlocated#183","unlocated#184","unlocated#185","unlocated#186","unlocated#187","unlocated#188","unlocated#189","unlocated#190","unlocated#191","unlocated#192","unlocated#193","unlocated#194","unlocated#195","unlocated#196","unlocated#197","unlocated#198","unlocated#199","unlocated#200"],"ok":true,"meta":{"total":201,"truncated":true}},
  {"name":"cap-dedup","kind":"findings","value":["unlocated#1","unlocated#2","unlocated#3","unlocated#4","unlocated#5","unlocated#6","unlocated#7","unlocated#8","unlocated#9","unlocated#10","unlocated#11","unlocated#12","unlocated#13","unlocated#14","unlocated#15","unlocated#16","unlocated#17","unlocated#18","unlocated#19","unlocated#20","unlocated#21","unlocated#22","unlocated#23","unlocated#24","unlocated#25","unlocated#26","unlocated#27","unlocated#28","unlocated#29","unlocated#30","unlocated#31","unlocated#32","unlocated#33","unlocated#34","unlocated#35","unlocated#36","unlocated#37","unlocated#38","unlocated#39","unlocated#40","unlocated#41","unlocated#42","unlocated#43","unlocated#44","unlocated#45","unlocated#46","unlocated#47","unlocated#48","unlocated#49","unlocated#50","unlocated#51","unlocated#52","unlocated#53","unlocated#54","unlocated#55","unlocated#56","unlocated#57","unlocated#58","unlocated#59","unlocated#60","unlocated#61","unlocated#62","unlocated#63","unlocated#64","unlocated#65","unlocated#66","unlocated#67","unlocated#68","unlocated#69","unlocated#70","unlocated#71","unlocated#72","unlocated#73","unlocated#74","unlocated#75","unlocated#76","unlocated#77","unlocated#78","unlocated#79","unlocated#80","unlocated#81","unlocated#82","unlocated#83","unlocated#84","unlocated#85","unlocated#86","unlocated#87","unlocated#88","unlocated#89","unlocated#90","unlocated#91","unlocated#92","unlocated#93","unlocated#94","unlocated#95","unlocated#96","unlocated#97","unlocated#98","unlocated#99","unlocated#100","unlocated#101","unlocated#102","unlocated#103","unlocated#104","unlocated#105","unlocated#106","unlocated#107","unlocated#108","unlocated#109","unlocated#110","unlocated#111","unlocated#112","unlocated#113","unlocated#114","unlocated#115","unlocated#116","unlocated#117","unlocated#118","unlocated#119","unlocated#120","unlocated#121","unlocated#122","unlocated#123","unlocated#124","unlocated#125","unlocated#126","unlocated#127","unlocated#128","unlocated#129","unlocated#130","unlocated#131","unlocated#132","unlocated#133","unlocated#134","unlocated#135","unlocated#136","unlocated#137","unlocated#138","unlocated#139","unlocated#140","unlocated#141","unlocated#142","unlocated#143","unlocated#144","unlocated#145","unlocated#146","unlocated#147","unlocated#148","unlocated#149","unlocated#150","unlocated#151","unlocated#152","unlocated#153","unlocated#154","unlocated#155","unlocated#156","unlocated#157","unlocated#158","unlocated#159","unlocated#160","unlocated#161","unlocated#162","unlocated#163","unlocated#164","unlocated#165","unlocated#166","unlocated#167","unlocated#168","unlocated#169","unlocated#170","unlocated#171","unlocated#172","unlocated#173","unlocated#174","unlocated#175","unlocated#176","unlocated#177","unlocated#178","unlocated#179","unlocated#180","unlocated#181","unlocated#182","unlocated#183","unlocated#184","unlocated#185","unlocated#186","unlocated#187","unlocated#188","unlocated#189","unlocated#190","unlocated#191","unlocated#192","unlocated#193","unlocated#194","unlocated#195","unlocated#196","unlocated#197","unlocated#198","unlocated#199","unlocated#200"],"ok":true,"meta":{"total":250}},
  {"name":"nothing-cut","kind":"findings","value":["unlocated#1","unlocated#2","unlocated#3","unlocated#4","unlocated#5","unlocated#6","unlocated#7","unlocated#8","unlocated#9","unlocated#10","unlocated#11","unlocated#12","unlocated#13","unlocated#14","unlocated#15","unlocated#16","unlocated#17","unlocated#18","unlocated#19","unlocated#20","unlocated#21","unlocated#22","unlocated#23","unlocated#24","unlocated#25","unlocated#26","unlocated#27","unlocated#28","unlocated#29","unlocated#30","unlocated#31","unlocated#32","unlocated#33","unlocated#34","unlocated#35","unlocated#36","unlocated#37","unlocated#38","unlocated#39","unlocated#40","unlocated#41","unlocated#42","unlocated#43","unlocated#44","unlocated#45","unlocated#46","unlocated#47","unlocated#48","unlocated#49","unlocated#50","unlocated#51","unlocated#52","unlocated#53","unlocated#54","unlocated#55","unlocated#56","unlocated#57","unlocated#58","unlocated#59","unlocated#60","unlocated#61","unlocated#62","unlocated#63","unlocated#64","unlocated#65","unlocated#66","unlocated#67","unlocated#68","unlocated#69","unlocated#70","unlocated#71","unlocated#72","unlocated#73","unlocated#74","unlocated#75","unlocated#76","unlocated#77","unlocated#78","unlocated#79","unlocated#80","unlocated#81","unlocated#82","unlocated#83","unlocated#84","unlocated#85","unlocated#86","unlocated#87","unlocated#88","unlocated#89","unlocated#90","unlocated#91","unlocated#92","unlocated#93","unlocated#94","unlocated#95","unlocated#96","unlocated#97","unlocated#98","unlocated#99","unlocated#100","unlocated#101","unlocated#102","unlocated#103","unlocated#104","unlocated#105","unlocated#106","unlocated#107","unlocated#108","unlocated#109","unlocated#110","unlocated#111","unlocated#112","unlocated#113","unlocated#114","unlocated#115","unlocated#116","unlocated#117","unlocated#118","unlocated#119","unlocated#120","unlocated#121","unlocated#122","unlocated#123","unlocated#124","unlocated#125","unlocated#126","unlocated#127","unlocated#128","unlocated#129","unlocated#130","unlocated#131","unlocated#132","unlocated#133","unlocated#134","unlocated#135","unlocated#136","unlocated#137","unlocated#138","unlocated#139","unlocated#140","unlocated#141","unlocated#142","unlocated#143","unlocated#144","unlocated#145","unlocated#146","unlocated#147","unlocated#148","unlocated#149","unlocated#150","unlocated#151","unlocated#152","unlocated#153","unlocated#154","unlocated#155","unlocated#156","unlocated#157","unlocated#158","unlocated#159","unlocated#160","unlocated#161","unlocated#162","unlocated#163","unlocated#164","unlocated#165","unlocated#166","unlocated#167","unlocated#168","unlocated#169","unlocated#170","unlocated#171","unlocated#172","unlocated#173","unlocated#174","unlocated#175","unlocated#176","unlocated#177","unlocated#178","unlocated#179","unlocated#180","unlocated#181","unlocated#182","unlocated#183","unlocated#184","unlocated#185","unlocated#186","unlocated#187","unlocated#188","unlocated#189","unlocated#190","unlocated#191","unlocated#192","unlocated#193","unlocated#194","unlocated#195","unlocated#196","unlocated#197","unlocated#198","unlocated#199","unlocated#200"],"ok":false,"meta":{"total":200,"truncated":true}},
  {"name":"below-cap-cut","kind":"findings","value":["unlocated#1","unlocated#2","unlocated#3","unlocated#4","unlocated#5","unlocated#6","unlocated#7","unlocated#8","unlocated#9","unlocated#10","unlocated#11","unlocated#12","unlocated#13","unlocated#14","unlocated#15","unlocated#16","unlocated#17","unlocated#18","unlocated#19","unlocated#20","unlocated#21","unlocated#22","unlocated#23","unlocated#24","unlocated#25","unlocated#26","unlocated#27","unlocated#28","unlocated#29","unlocated#30","unlocated#31","unlocated#32","unlocated#33","unlocated#34","unlocated#35","unlocated#36","unlocated#37","unlocated#38","unlocated#39","unlocated#40","unlocated#41","unlocated#42","unlocated#43","unlocated#44","unlocated#45","unlocated#46","unlocated#47","unlocated#48","unlocated#49","unlocated#50","unlocated#51","unlocated#52","unlocated#53","unlocated#54","unlocated#55","unlocated#56","unlocated#57","unlocated#58","unlocated#59","unlocated#60","unlocated#61","unlocated#62","unlocated#63","unlocated#64","unlocated#65","unlocated#66","unlocated#67","unlocated#68","unlocated#69","unlocated#70","unlocated#71","unlocated#72","unlocated#73","unlocated#74","unlocated#75","unlocated#76","unlocated#77","unlocated#78","unlocated#79","unlocated#80","unlocated#81","unlocated#82","unlocated#83","unlocated#84","unlocated#85","unlocated#86","unlocated#87","unlocated#88","unlocated#89","unlocated#90","unlocated#91","unlocated#92","unlocated#93","unlocated#94","unlocated#95","unlocated#96","unlocated#97","unlocated#98","unlocated#99","unlocated#100","unlocated#101","unlocated#102","unlocated#103","unlocated#104","unlocated#105","unlocated#106","unlocated#107","unlocated#108","unlocated#109","unlocated#110","unlocated#111","unlocated#112","unlocated#113","unlocated#114","unlocated#115","unlocated#116","unlocated#117","unlocated#118","unlocated#119","unlocated#120","unlocated#121","unlocated#122","unlocated#123","unlocated#124","unlocated#125","unlocated#126","unlocated#127","unlocated#128","unlocated#129","unlocated#130","unlocated#131","unlocated#132","unlocated#133","unlocated#134","unlocated#135","unlocated#136","unlocated#137","unlocated#138","unlocated#139","unlocated#140","unlocated#141","unlocated#142","unlocated#143","unlocated#144","unlocated#145","unlocated#146","unlocated#147","unlocated#148","unlocated#149","unlocated#150","unlocated#151","unlocated#152","unlocated#153","unlocated#154","unlocated#155","unlocated#156","unlocated#157","unlocated#158","unlocated#159","unlocated#160","unlocated#161","unlocated#162","unlocated#163","unlocated#164","unlocated#165","unlocated#166","unlocated#167","unlocated#168","unlocated#169","unlocated#170","unlocated#171","unlocated#172","unlocated#173","unlocated#174","unlocated#175","unlocated#176","unlocated#177","unlocated#178","unlocated#179","unlocated#180","unlocated#181","unlocated#182","unlocated#183","unlocated#184","unlocated#185","unlocated#186","unlocated#187","unlocated#188","unlocated#189","unlocated#190","unlocated#191","unlocated#192","unlocated#193","unlocated#194","unlocated#195","unlocated#196","unlocated#197","unlocated#198","unlocated#199"],"ok":false,"meta":{"total":300,"truncated":true}},
  {"name":"missing-total","kind":"findings","value":["a.mjs:1"],"ok":false,"meta":{"truncated":true}},
  {"name":"total-zero","kind":"findings","value":["a.mjs:1"],"ok":false,"meta":{"total":0}},
  {"name":"total-negative","kind":"findings","value":["a.mjs:1"],"ok":false,"meta":{"total":-1}},
  {"name":"total-fraction","kind":"findings","value":["a.mjs:1"],"ok":false,"meta":{"total":1.5}},
  {"name":"total-string","kind":"findings","value":["a.mjs:1"],"ok":false,"meta":{"total":"2"}},
  {"name":"total-unsafe","kind":"findings","value":["a.mjs:1"],"ok":false,"meta":{"total":9007199254740992}},
  {"name":"total-below-length","kind":"findings","value":["a.mjs:1","b.mjs:2"],"ok":false,"meta":{"total":1}},
  {"name":"none-total","kind":"findings","value":"none","ok":false,"meta":{"total":1}},
  {"name":"none-truncated","kind":"findings","value":"none","ok":false,"meta":{"truncated":false}},
  {"name":"truncated-string","kind":"findings","value":["a.mjs:1"],"ok":false,"meta":{"truncated":"yes"}}
]
// FRF-V1-END
;

describe('FRF-V1 serialization', () => {
  for (const [kind, validate] of [['pr', validPr], ['findings', validFindings]]) {
    it.each(FRF_V1.filter((r) => r.kind === kind))
    (`vector-FRF-V1-${kind === 'pr' ? 'validPr' : 'validFindings'}: $name`, ({ value, meta, ok }) => {
      const result = validate(value, meta);
      expect(result.ok).toBe(ok);
      if (!ok) expect(result.error).toEqual(expect.any(String));
    });
  }

  it('toPrFields adapts only a positive safe integer or null with a valid card', () => {
    expect(toPrFields(55)).toEqual({ pr: 55 });
    expect(toPrFields(null, 'card-1')).toEqual({ pr: 'none', card: 'card-1' });
    for (const [pr, card] of [[null, undefined], [undefined, 'a'], ['55', 'a'], [0, 'a'], [null, '.a']]) {
      expect(() => toPrFields(pr, card)).toThrow();
    }
  });

  it('rejects the whole findings list when a valid entry is followed by a bad path', () => {
    expect(validFindings(['a.mjs:1', 'a\u0000.mjs:1'])).toEqual({
      ok: false, error: expect.stringContaining('invalid-findings'),
    });
  });

  it('refuses malformed containers, non-string entries and sparse findings', () => {
    for (const value of [undefined, null, {}, 1, 'a.mjs:1', [undefined], [null], [1], Array(1)]) {
      expect(validFindings(value).ok).toBe(false);
    }
    for (const metadata of [null, [], 'metadata']) expect(validFindings(['a.mjs:1'], metadata).ok).toBe(false);
  });

  it.each(['\n', '\r', '\r\n', '\u2028', '\u2029'])('strict-rejects-trailing-line-terminators %j', (end) => {
    for (const card of [`a${end}`, `a${end}b`]) expect(validPr({ pr: 'none', card }).ok).toBe(false);
    for (const entry of ['a.mjs:1', 'unlocated#1']) {
      expect(validFindings([entry + end]).ok).toBe(false);
      expect(validFindings([entry + end + 'b']).ok).toBe(false);
      expect(validFindings([entry]).ok).toBe(true);
    }
    expect(validPr({ pr: 'none', card: 'a' }).ok).toBe(true);
  });
});

describe('normalizeFailingTests', () => {
  const unavailable = [undefined, null, 'test', {}, [1, null, {}], []];
  it.each(unavailable.map((tests) => ({ tests })))('unknown evidence for unavailable tests: $tests', ({ tests }) => {
    for (const jobs of [undefined, [], 'integration', {}]) {
      expect(normalizeFailingTests(tests, jobs)).toEqual({ findings: 'none' });
    }
    expect(normalizeFailingTests(tests, ['integration'])).toEqual({ findings: 'none', evidenceUnknown: true });
  });
  it('omitted tests give none without claiming known evidence', () => {
    expect(normalizeFailingTests()).toEqual({ findings: 'none' });
  });
  it('collapses exact duplicates only, preserving distinct strings with the same prefix', () => {
    expect(normalizeFailingTests(['a.test.mjs > one', 'a.test.mjs > one', null, 'a.test.mjs > two']))
      .toEqual({ findings: ['unlocated#1', 'unlocated#2'], findingsTotal: 2 });
  });
  it.each([200, 201])('caps %i distinct annotations without copying untrusted text', (count) => {
    const tests = Array.from({ length: count }, (_, i) => `unsafe title ${i}`);
    expect(normalizeFailingTests(tests, ['integration'])).toEqual({
      findings: Array.from({ length: 200 }, (_, i) => `unlocated#${i + 1}`), findingsTotal: count,
      ...(count > 200 ? { findingsTruncated: true } : {}),
    });
  });
});
