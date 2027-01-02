# Flow backlog

Open tasks only. How to claim and finish a task is in the [backlog guide](README.md). Keep each task's status line current; a claim lives in an open draft PR titled `FLOW-<id>: <title>` with a `Claim` block in its body ([how](README.md#tracking-progress-so-lanes-dont-collide)). Before you start, read the open PRs and the table below.

Types: `SMALL CYCLE` (one PR, no new screen), `SMALL UI` (one PR with a UI change, design review), `PLAN FIRST` (plan and mockup, owner approval before any build), `BUG`, `MCP` (flow-mcp work), `BACKLOG NIT` (reviewer follow-ups, batch several per PR).

Statuses: `ready`, `claimed`, `in-progress`, `plan-first`, `on-hold` (owner's go needed), `future` (parked by the owner, in [Future features](#future-features)), `blocked`, `done`.

Last full sync: 2026-10-07. Lanes table: 2026-10-16.

## Lanes now

Which lanes run and what each one is on ([lanes](README.md#lanes-and-how-many-run-at-once)). The open PRs and their `Claim` blocks say exactly which files are taken; this table says who owns what. Only the lane manager edits it (in tasks/index-source.md, in its own commits) when a lane starts, stops, or changes what it owns; a lane's PR changes only its own task files.

| Lane | Owns now | Next |
| --- | --- | --- |
| Review state (lane manager) | Runs the lanes, reviews and assigns tasks; edits this table and the lane rows only. Owns no code task | Assigns the next task to each free lane |
| UI builder lanes | FLOW-363 step 4 on #617, then FLOW-364 (Home) and FLOW-366 (month lines and transaction page) | The next redesign batch after 363 step 4 merges |
| Dev lane | FLOW-835 and backlog sync (smoke-readonly copy, stale statuses, this table), then the PR-check e2e job for UI PRs | Assigned by the Review state lane |
| Flow MCP agent | Data only: real bookkeeping through the MCP tools; never changes the repo. No open requests at 07:27Z | Requests go to the Review state lane |
| Backlog report | The status page: https://claude.ai/artifact/VK2hGv7HHmVMn2h7BYKS1P | Refreshed on request |

Five lanes, 2026-10-16.

Merge rule since 15:22Z: right before merging, a lane looks at main's latest workflow run; if it is a full suite and deploy run still in progress, the lane holds its merge until that run completes. The lane manager still announces holds, to every lane. Since 17:35Z: only the deploy run exercises the stories and e2e; the plan-only runs between deploys do not, so a merge can turn main red up to four merges later than it lands.

## Priority queue

Take tasks in this order. The fast-cycle and cleanup rows (F1 to F3, owner 2026-10-15) come first, one at a time. The approved redesign (R rows, [plan](../design/REDESIGN-PLAN.md)) comes first, for the UI lanes: R1 alone; R2 and R3 once R1 has merged; then the screens, one area batch (R4 to R11) per lane at a time, each after R1, R2 and R3 have merged. Dev lanes skip the R rows and take the first numbered task. On-hold and plan-first items are listed so nobody starts them by mistake. Future features are not in the queue; they wait in [Future features](#future-features).

| # | Id |
| --- | --- |
| F1 | FLOW-832 |
| F2 | FLOW-833 |
| F3 | FLOW-834 |
| R1 | FLOW-363 |
| R2 | FLOW-371 |
| R3 | FLOW-372 |
| R4a | FLOW-364 |
| R4b | FLOW-366 |
| R4c | FLOW-374 |
| R4d | FLOW-375 |
| R5a | FLOW-365 |
| R5b | FLOW-367 |
| R6a | FLOW-445 |
| R6b | FLOW-446 |
| R6c | FLOW-139 |
| R7a | FLOW-140 |
| R7b | FLOW-141 |
| R8 | FLOW-447 |
| R9a | FLOW-368 |
| R9b | FLOW-369 |
| R9c | FLOW-370 |
| R10a | FLOW-512 |
| R10b | FLOW-513 |
| R11 | FLOW-514 |
| 1 | FLOW-102 |
| 2 | FLOW-109 |
| 3 | FLOW-111 |
| 4 | FLOW-201 |
| 5 | FLOW-202 |
| 6 | FLOW-105 |
| 7 | FLOW-311 |
| 8 | FLOW-602 |
| 9 | FLOW-603 |
| 10 | FLOW-112 |
| 10b | FLOW-121 |
| 10c | FLOW-122 |
| 10d | FLOW-126 |
| 10e | FLOW-127 |
| 11 | FLOW-204 |
| 12 | FLOW-203 |
| 13 | FLOW-116 |
| 13b | FLOW-128 |
| 13c | FLOW-206 |
| 14 | FLOW-509 |
| 15 | FLOW-902 |
| 16 | FLOW-901 |
| 17 | FLOW-107 |
| 18 | FLOW-511 |
| 19 | FLOW-113 |
| 20 | FLOW-301 |
| 21 | FLOW-302 |
| 22 | FLOW-303 |
| 23 | FLOW-108 |
| 24 | FLOW-103 |
| 25 | FLOW-106 |
| 26 | FLOW-701 |
| 27 | FLOW-501 |
| 28 | FLOW-604 |
| 29 | FLOW-117 |
| 30 | FLOW-118 |
| 31 | FLOW-119 |
| 32 | FLOW-120 |
| 32b | FLOW-129 |
| 32c | FLOW-130 |
| 33 | FLOW-208 |
| 34 | FLOW-605 |
| 34b | FLOW-606 |
| 35 | FLOW-209 |
| 36 | FLOW-125 |
| 37 | FLOW-123 |
| 37b | FLOW-131 |
| 37c | FLOW-312 |
| 37d | FLOW-133 |
| 37e | FLOW-132 |
| 37f | FLOW-134 |
| 37g | FLOW-135 |
| 37h | FLOW-136 |
| 38 | FLOW-313 |
| 39 | FLOW-314 |
| 40 | FLOW-124 |
| 41 | FLOW-319 |
| 42 | FLOW-320 |
| 43 | FLOW-410 |
| 44 | FLOW-321 |
| 45 | FLOW-322 |
| 46 | FLOW-411 |
| 47 | FLOW-323 |
| 48 | FLOW-324 |
| 49 | FLOW-325 |
| 50 | FLOW-326 |
| 51 | FLOW-327 |
| 52 | FLOW-328 |
| 53 | FLOW-329 |
| 54 | FLOW-330 |
| 55 | FLOW-331 |
| 56 | FLOW-332 |
| 57 | FLOW-333 |
| 58 | FLOW-334 |
| 59 | FLOW-335 |
| 60 | FLOW-336 |
| 61 | FLOW-337 |
| 62 | FLOW-706 |
| 63 | FLOW-338 |
| 64 | FLOW-339 |
| 65 | FLOW-340 |
| 66 | FLOW-341 |
| 67 | FLOW-342 |
| 68 | FLOW-343 |
| 69 | FLOW-344 |
| 70 | FLOW-345 |
| 71 | FLOW-347 |
| 72 | FLOW-348 |
| 73 | FLOW-349 |
| 74 | FLOW-413 |
| 75 | FLOW-350 |
| 76 | FLOW-414 |
| 77 | FLOW-351 |
| 78 | FLOW-352 |
| 79 | FLOW-353 |
| 80 | FLOW-354 |
| 81 | FLOW-355 |
| 82 | FLOW-138 |
| 83 | FLOW-356 |
| 84 | FLOW-357 |
| 85 | FLOW-358 |
| 86 | FLOW-359 |
| 87 | FLOW-360 |
| 78 | FLOW-346 |

Everything else follows by area, roughly in priority order inside each area.

## P&L and loans

- FLOW-1046
- FLOW-1055
- FLOW-1058
- FLOW-102
- FLOW-109
- FLOW-111
- FLOW-123
- FLOW-131
- FLOW-112
- FLOW-121
- FLOW-126
- FLOW-127
- FLOW-122
- FLOW-113
- FLOW-116
- FLOW-128
- FLOW-107
- FLOW-125
- FLOW-108
- FLOW-124
- FLOW-103
- FLOW-105
- FLOW-117
- FLOW-118
- FLOW-119
- FLOW-120
- FLOW-129
- FLOW-130
- FLOW-132
- FLOW-134
- FLOW-135
- FLOW-136
- FLOW-106
- FLOW-110
- FLOW-114
- FLOW-115
- FLOW-414
- FLOW-434
- FLOW-139
- FLOW-140
- FLOW-141
- FLOW-142
- FLOW-143
- FLOW-144
- FLOW-145
- FLOW-146
- FLOW-147
- FLOW-148
- FLOW-149
- FLOW-150
- FLOW-151
- FLOW-152
- FLOW-153
- FLOW-154
- FLOW-158
- FLOW-1435
- FLOW-155
- FLOW-156
- FLOW-157
- FLOW-159
- FLOW-160
- FLOW-161
- FLOW-162
- FLOW-163
- FLOW-164
- FLOW-165
- FLOW-166
- FLOW-167
- FLOW-168
- FLOW-169
- FLOW-170
- FLOW-171
- FLOW-172
- FLOW-1100
- FLOW-1106
- FLOW-1107
- FLOW-173
- FLOW-174
- FLOW-176
- FLOW-177
- FLOW-988
- FLOW-989
- FLOW-991
- FLOW-992
- FLOW-993
- FLOW-995
- FLOW-996
- FLOW-997
- FLOW-920
- FLOW-930
- FLOW-935
- FLOW-936
- FLOW-937
- FLOW-940
- FLOW-942
- FLOW-948
- FLOW-950
- FLOW-951
- FLOW-952
- FLOW-953
- FLOW-954
- FLOW-955
- FLOW-962
- FLOW-964
- FLOW-1439

## MCP

- FLOW-201
- FLOW-202
- FLOW-203
- FLOW-204
- FLOW-205
- FLOW-206
- FLOW-210
- FLOW-211
- FLOW-212
- FLOW-207
- FLOW-208
- FLOW-209
- FLOW-213
- FLOW-214
- FLOW-215
- FLOW-216
- FLOW-217
- FLOW-218
- FLOW-515
- FLOW-939
- FLOW-1168
- FLOW-1360
- FLOW-1361
- FLOW-1383
- FLOW-1384
- FLOW-1392
- FLOW-1385
- FLOW-1386
- FLOW-1387
- FLOW-1456
- FLOW-1388
- FLOW-1389
- FLOW-1390
- FLOW-1440
- FLOW-1441
- FLOW-1391
- FLOW-1394
- FLOW-1395
- FLOW-1396
- FLOW-1397
- FLOW-1398
- FLOW-1399
- FLOW-1400
- FLOW-1401
- FLOW-1402
- FLOW-1427
- FLOW-1428
- FLOW-1429
- FLOW-1430
- FLOW-1432
- FLOW-1442
- FLOW-1443
- FLOW-1444
- FLOW-1445
- FLOW-1447
- FLOW-1448
- FLOW-1449
- FLOW-1450
- FLOW-1451
- FLOW-1452
- FLOW-1453
- FLOW-1454
- FLOW-1455
- FLOW-1457
- FLOW-1458
- FLOW-1459
- FLOW-1460
- FLOW-1403
- FLOW-1404
- FLOW-1405
- FLOW-1406
- FLOW-1407
- FLOW-1408
- FLOW-1409
- FLOW-1410
- FLOW-1411
- FLOW-1412
- FLOW-1413
- FLOW-1414
- FLOW-1415
- FLOW-1416
- FLOW-1417
- FLOW-1418
- FLOW-1419
- FLOW-1420
- FLOW-1421
- FLOW-1422
- FLOW-1423
- FLOW-1424
- FLOW-1425
- FLOW-1426
- FLOW-1431
- FLOW-1433
- FLOW-1434
- FLOW-1436

## Transactions and app UX

- FLOW-1437
- FLOW-1438
- FLOW-1043
- FLOW-1035
- FLOW-1110
- FLOW-1156
- FLOW-1157
- FLOW-1158
- FLOW-1111
- FLOW-1112
- FLOW-1113
- FLOW-1114
- FLOW-1036
- FLOW-1048
- FLOW-1049
- FLOW-1039
- FLOW-1040
- FLOW-1042
- FLOW-1050
- FLOW-1051
- FLOW-1052
- FLOW-1056
- FLOW-1059
- FLOW-1060
- FLOW-1061
- FLOW-1062
- FLOW-1063
- FLOW-1064
- FLOW-1065
- FLOW-1066
- FLOW-1067
- FLOW-1074
- FLOW-1075
- FLOW-1076
- FLOW-1077
- FLOW-1078
- FLOW-1079
- FLOW-1266
- FLOW-1081
- FLOW-1188
- FLOW-1096
- FLOW-1099
- FLOW-1084
- FLOW-1085
- FLOW-1086
- FLOW-1087
- FLOW-1094
- FLOW-1095
- FLOW-1097
- FLOW-1103
- FLOW-311
- FLOW-133
- FLOW-137
- FLOW-312
- FLOW-301
- FLOW-302
- FLOW-313
- FLOW-303
- FLOW-314
- FLOW-304
- FLOW-315
- FLOW-305
- FLOW-307
- FLOW-308
- FLOW-309
- FLOW-310
- FLOW-319
- FLOW-320
- FLOW-321
- FLOW-322
- FLOW-323
- FLOW-324
- FLOW-325
- FLOW-326
- FLOW-327
- FLOW-328
- FLOW-329
- FLOW-330
- FLOW-331
- FLOW-332
- FLOW-333
- FLOW-334
- FLOW-335
- FLOW-336
- FLOW-337
- FLOW-338
- FLOW-339
- FLOW-340
- FLOW-341
- FLOW-342
- FLOW-343
- FLOW-344
- FLOW-345
- FLOW-347
- FLOW-348
- FLOW-349
- FLOW-350
- FLOW-351
- FLOW-352
- FLOW-353
- FLOW-354
- FLOW-355
- FLOW-138
- FLOW-356
- FLOW-357
- FLOW-358
- FLOW-359
- FLOW-361
- FLOW-362
- FLOW-420
- FLOW-422
- FLOW-423
- FLOW-424
- FLOW-425
- FLOW-426
- FLOW-427
- FLOW-428
- FLOW-429
- FLOW-346
- FLOW-431
- FLOW-363
- FLOW-371
- FLOW-372
- FLOW-373
- FLOW-374
- FLOW-375
- FLOW-364
- FLOW-958
- FLOW-959
- FLOW-960
- FLOW-961
- FLOW-963
- FLOW-965
- FLOW-966
- FLOW-967
- FLOW-968
- FLOW-969
- FLOW-970
- FLOW-971
- FLOW-972
- FLOW-973
- FLOW-975
- FLOW-976
- FLOW-979
- FLOW-365
- FLOW-921
- FLOW-366
- FLOW-367
- FLOW-368
- FLOW-369
- FLOW-370
- FLOW-922
- FLOW-916
- FLOW-917
- FLOW-919
- FLOW-923
- FLOW-926
- FLOW-946
- FLOW-947
- FLOW-949
- FLOW-984
- FLOW-986
- FLOW-987
- FLOW-990
- FLOW-994
- FLOW-1000
- FLOW-1001
- FLOW-1002
- FLOW-1003
- FLOW-1004
- FLOW-1005
- FLOW-1006
- FLOW-1008
- FLOW-1009
- FLOW-1010
- FLOW-1011
- FLOW-1012
- FLOW-1013
- FLOW-1014
- FLOW-1015
- FLOW-1016
- FLOW-1017
- FLOW-1018
- FLOW-1024
- FLOW-1030
- FLOW-1031
- FLOW-1164
- FLOW-1165
- FLOW-1340
- FLOW-1167

## Projects and reports

- FLOW-1208
- FLOW-1082
- FLOW-1083
- FLOW-1098
- FLOW-1108
- FLOW-1101
- FLOW-1102
- FLOW-1120
- FLOW-1123
- FLOW-1180
- FLOW-1104
- FLOW-1105
- FLOW-1088
- FLOW-1089
- FLOW-1090
- FLOW-1091
- FLOW-1092
- FLOW-1093
- FLOW-1044
- FLOW-1045
- FLOW-1047
- FLOW-1068
- FLOW-1199
- FLOW-1200
- FLOW-1198
- FLOW-1069
- FLOW-1070
- FLOW-1071
- FLOW-1072
- FLOW-1073
- FLOW-1053
- FLOW-1054
- FLOW-1057
- FLOW-401
- FLOW-402
- FLOW-403
- FLOW-404
- FLOW-405
- FLOW-406
- FLOW-360
- FLOW-407
- FLOW-408
- FLOW-409
- FLOW-410
- FLOW-411
- FLOW-412
- FLOW-413
- FLOW-432
- FLOW-418
- FLOW-415
- FLOW-430
- FLOW-1037
- FLOW-1038
- FLOW-1041
- FLOW-416
- FLOW-436
- FLOW-417
- FLOW-419
- FLOW-433
- FLOW-435
- FLOW-437
- FLOW-438
- FLOW-439
- FLOW-440
- FLOW-441
- FLOW-442
- FLOW-443
- FLOW-444
- FLOW-445
- FLOW-446
- FLOW-447
- FLOW-448
- FLOW-449
- FLOW-450
- FLOW-451
- FLOW-452
- FLOW-453
- FLOW-454
- FLOW-460
- FLOW-461
- FLOW-462
- FLOW-463
- FLOW-464
- FLOW-465
- FLOW-466
- FLOW-455
- FLOW-456
- FLOW-457
- FLOW-458
- FLOW-459
- FLOW-467
- FLOW-468
- FLOW-469
- FLOW-470
- FLOW-471
- FLOW-472
- FLOW-473
- FLOW-474
- FLOW-1117
- FLOW-1118
- FLOW-1119
- FLOW-1121
- FLOW-1122
- FLOW-1124
- FLOW-1125
- FLOW-1126
- FLOW-1127
- FLOW-1128
- FLOW-1129
- FLOW-1148
- FLOW-1149
- FLOW-1150
- FLOW-1179
- FLOW-1132
- FLOW-1133
- FLOW-1134
- FLOW-1135
- FLOW-1151
- FLOW-1152
- FLOW-1153
- FLOW-1154
- FLOW-1155
- FLOW-1173
- FLOW-1174
- FLOW-1175
- FLOW-1141
- FLOW-1142
- FLOW-1143
- FLOW-1144
- FLOW-1146
- FLOW-1147
- FLOW-1159
- FLOW-1446
- FLOW-1169
- FLOW-1136
- FLOW-1137
- FLOW-1138
- FLOW-1139
- FLOW-1140
- FLOW-1218
- FLOW-1219
- FLOW-1220
- FLOW-1221
- FLOW-1231
- FLOW-1246
- FLOW-1247
- FLOW-1248
- FLOW-1249
- FLOW-1254
- FLOW-1255
- FLOW-1256
- FLOW-1257
- FLOW-1258
- FLOW-1263
- FLOW-1264
- FLOW-1265
- FLOW-1337
- FLOW-1338
- FLOW-1339
- FLOW-1351
- FLOW-1352
- FLOW-1277

## Onboarding, Settings and connectors

- FLOW-501
- FLOW-502
- FLOW-503
- FLOW-504
- FLOW-505
- FLOW-506
- FLOW-507
- FLOW-508
- FLOW-509
- FLOW-511
- FLOW-510
- FLOW-512
- FLOW-513
- FLOW-514
- FLOW-516
- FLOW-517
- FLOW-518
- FLOW-956
- FLOW-957

- FLOW-918
- FLOW-924
- FLOW-925
- FLOW-938
- FLOW-941
- FLOW-519
- FLOW-520
- FLOW-1160
- FLOW-1161
- FLOW-1162
- FLOW-1178
- FLOW-1163
- FLOW-1222

## Multi-company and team

- FLOW-601
- FLOW-602
- FLOW-604
- FLOW-603
- FLOW-606
- FLOW-605
- FLOW-421
- FLOW-927

## Jev

- FLOW-701
- FLOW-702
- FLOW-703
- FLOW-704
- FLOW-707
- FLOW-1032
- FLOW-1033
- FLOW-1034
- FLOW-1382

## Infra and CI


- FLOW-838
- FLOW-1317
- FLOW-1319
- FLOW-1321
- FLOW-1333
- FLOW-839
- FLOW-840
- FLOW-841
- FLOW-842
- FLOW-843
- FLOW-844
- FLOW-845
- FLOW-846
- FLOW-847
- FLOW-848
- FLOW-849
- FLOW-850
- FLOW-851
- FLOW-852
- FLOW-854
- FLOW-855
- FLOW-856
- FLOW-857
- FLOW-858
- FLOW-859
- FLOW-860
- FLOW-861
- FLOW-862
- FLOW-863
- FLOW-864
- FLOW-865
- FLOW-866
- FLOW-867
- FLOW-868
- FLOW-869
- FLOW-871
- FLOW-874
- FLOW-870
- FLOW-873
- FLOW-872
- FLOW-875
- FLOW-877
- FLOW-881
- FLOW-876
- FLOW-878
- FLOW-879
- FLOW-880
- FLOW-853
- FLOW-705
- FLOW-706
- FLOW-801
- FLOW-802
- FLOW-804
- FLOW-807
- FLOW-808
- FLOW-809
- FLOW-810
- FLOW-811
- FLOW-812
- FLOW-813
- FLOW-814
- FLOW-815
- FLOW-974
- FLOW-978
- FLOW-980
- FLOW-981
- FLOW-982
- FLOW-816
- FLOW-817
- FLOW-818
- FLOW-977
- FLOW-983
- FLOW-985
- FLOW-998
- FLOW-1007
- FLOW-1019
- FLOW-1020
- FLOW-1023
- FLOW-1029
- FLOW-1080
- FLOW-1109
- FLOW-1115
- FLOW-1116
- FLOW-1171
- FLOW-1189
- FLOW-1190
- FLOW-1191
- FLOW-1192
- FLOW-1193
- FLOW-1194
- FLOW-1195
- FLOW-1196
- FLOW-1201
- FLOW-1202
- FLOW-1203
- FLOW-1204
- FLOW-1205
- FLOW-1206
- FLOW-1207
- FLOW-1209
- FLOW-1210
- FLOW-1211
- FLOW-1212
- FLOW-1213
- FLOW-1214
- FLOW-1215
- FLOW-1216
- FLOW-1217
- FLOW-1223
- FLOW-1224
- FLOW-1225
- FLOW-1226
- FLOW-1227
- FLOW-1228
- FLOW-1229
- FLOW-1230
- FLOW-1232
- FLOW-1145
- FLOW-1025
- FLOW-1026
- FLOW-1027
- FLOW-1028
- FLOW-1233
- FLOW-1234
- FLOW-1235
- FLOW-1236
- FLOW-1239
- FLOW-1240
- FLOW-1241
- FLOW-1242
- FLOW-1243
- FLOW-1244
- FLOW-1245
- FLOW-1250
- FLOW-1251
- FLOW-1252
- FLOW-1253
- FLOW-1259
- FLOW-1260
- FLOW-1261
- FLOW-1262
- FLOW-1276
- FLOW-1278
- FLOW-1290
- FLOW-1291
- FLOW-1292
- FLOW-1293
- FLOW-1294
- FLOW-1295
- FLOW-1279
- FLOW-1296
- FLOW-1297
- FLOW-1298
- FLOW-1299
- FLOW-1300
- FLOW-1301
- FLOW-1302
- FLOW-1303
- FLOW-1304
- FLOW-1305
- FLOW-1306
- FLOW-1307
- FLOW-1308
- FLOW-1309
- FLOW-1310
- FLOW-1311
- FLOW-1312
- FLOW-1313
- FLOW-1314
- FLOW-1315
- FLOW-1316
- FLOW-1318
- FLOW-1320
- FLOW-1323
- FLOW-1322
- FLOW-1280
- FLOW-1281
- FLOW-1282
- FLOW-1283
- FLOW-1284
- FLOW-1267
- FLOW-1268
- FLOW-1269
- FLOW-1270
- FLOW-1271
- FLOW-1272
- FLOW-1273
- FLOW-1274
- FLOW-1275
- FLOW-1324
- FLOW-1325
- FLOW-1326
- FLOW-1327
- FLOW-1328
- FLOW-1329
- FLOW-1330
- FLOW-1331
- FLOW-1332
- FLOW-1342
- FLOW-1344
- FLOW-1343
- FLOW-1334
- FLOW-1335
- FLOW-1336
- FLOW-1341
- FLOW-1345
- FLOW-1346
- FLOW-1369
- FLOW-1347
- FLOW-1348
- FLOW-1349
- FLOW-1350
- FLOW-1353
- FLOW-1354
- FLOW-1355
- FLOW-1356
- FLOW-1379
- FLOW-1381
- FLOW-1357
- FLOW-1358
- FLOW-1378
- FLOW-1359
- FLOW-1362
- FLOW-1363
- FLOW-1364
- FLOW-1367
- FLOW-1376
- FLOW-1365
- FLOW-1366
- FLOW-1368
- FLOW-1370
- FLOW-1371
- FLOW-1372
- FLOW-1373
- FLOW-1374
- FLOW-1375
- FLOW-1377
- FLOW-1380
- FLOW-1393
- FLOW-1021
- FLOW-1022
- FLOW-999
- FLOW-819
- FLOW-820
- FLOW-821
- FLOW-822
- FLOW-823
- FLOW-824
- FLOW-825
- FLOW-826
- FLOW-827
- FLOW-828
- FLOW-829
- FLOW-830
- FLOW-831
- FLOW-832
- FLOW-833
- FLOW-834
- FLOW-835
- FLOW-837
- FLOW-1237
- FLOW-1238
- FLOW-915
- FLOW-928
- FLOW-929
- FLOW-943
- FLOW-1166
- FLOW-1176
- FLOW-1177
- FLOW-1197
- FLOW-1170
- FLOW-1172
- FLOW-1181
- FLOW-1182
- FLOW-1183
- FLOW-1184
- FLOW-1185
- FLOW-1186
- FLOW-1187

## Data hygiene (public repo)

- FLOW-901
- FLOW-902
- FLOW-903
- FLOW-904
- FLOW-905
- FLOW-906
- FLOW-907
- FLOW-908
- FLOW-909
- FLOW-910
- FLOW-911
- FLOW-912
- FLOW-913
- FLOW-914

## Future features

Features the owner parked for later. Nobody claims, plans, or builds them, and the lane manager doesn't schedule them, until the owner brings one back; then it moves to its area and the priority queue with a new status.

| Id | Parked |
| --- | --- |
| FLOW-306 | 2026-10-09 |
| FLOW-803 | 2026-10-09 |
| FLOW-805 | 2026-10-09 |
| FLOW-806 | 2026-10-09 |

## Done

Recently finished tasks move here with their PR, so the history stays readable. Older history is in [docs/changelog.md](../changelog.md).

| Id | Title | PR |
| --- | --- | --- |
| FLOW-209 | get_project follow-ups (#90 review) | #126 |
| FLOW-130 | Lock timeouts return retry in every MCP write (#123 review) | #124 |
| FLOW-120 | Loan project follow-ups (#89 review) | #121 |
| FLOW-104 | Reversals across directions | #76 |
| FLOW-101 | Loan payments count by their split parts | #70 |
| — | Categories kept out of the P&L, `set_category_pnl` | #67 |
| — | MCP `get_project` with a basis parameter | #66 |
| — | MCP `assign_expense_split` | #68 |
