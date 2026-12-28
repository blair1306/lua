# REL-004 / AC-OPCODES — joined source evidence (Lua 5.5.1)

**Status:** 85 enum entries joined to the `luaP_opmodes` table and effective `luaV_execute` handler anchors. This is a source index, not a substitute for reading helper bodies. `A/B/C`, variant fields and signed operands retain their meanings from the opcode definition comments. Effects below reproduce the definition-level contract; for details involving dynamic counts, metamethods, or frame changes, use the cited handler and notes.

## Evidence method and shared anchors

- **Ordinal/name/declared operands and nominal effect:** `lopcodes.h:231-348` (individual lines cited per row; the list terminates at `OP_EXTRAARG`, `NUM_OPCODES` at `351`).
- **OpMode:** each row cites its exact initializer in `lopcodes.c`; interpretation of packed mode and property bits: `lopcodes.c:16-17,22-109`; `lopcodes.h:415-430`.
- **Decoder bit layout and signed conversion:** C encoding contract/macros: `lopcodes.h:14-32,35-67,127-174`; app decoder implementation: `viz/src/engine/opcodes.ts:16-36`. It converts the word to unsigned 32-bit, extracts the low seven-bit opcode, chooses descriptor mode, extracts widths, and subtracts excess-K for signed fields.
- **Name/disassembly lookup:** names in enum order at `lopnames.h:13-101`; `viz/src/engine/opcodes.ts:25-36` maps ordinal to the name/mode descriptor. Feature contract: `viz/specs/features/05-disassembler.md:3-36`.
- **Effective VM path:** per-row `vmcase` anchor is the actual `luaV_execute` case in `lvm.c`. Dispatch forms/macros are in `lvm.c` around lines 1180-1238; computed-goto targets are `ljumptab.h:19-112`. Some cases group or invoke helpers; handler anchor is where execution semantics begin.
- **Per-opcode guide join:** each row gives the literal `expression` from an explicit entry in `viz/src/engine/opcodeGuide.ts` and the expression property line. Mechanical key-to-row join found **85/85 explicit entries** (no generic fallback rows). Generic fallback logic is separately at `opcodeGuide.ts:541-553`; it does not supply any of these 85 row expressions. Guide prose remains an application annotation, not a C-source proof. Full-inventory tests: `viz/src/engine/opcodeGuide.test.ts:20-30` and `viz/src/engine/registerAccess.test.ts:24-30`.

## Joined inventory

| # | Opcode | OpMode | Definition operands / effect | Guide expression / source | Enum definition | Mode initializer | Effective handler |
|---:|---|---|---|---|---|---|
| 0 | `OP_MOVE` | `iABC` | A B R[A] := R[B] | `R[A] = R[B]` (`opcodeGuide.ts:14`) | `lopcodes.h:235` | `lopcodes.c:24` | `lvm.c:1239` |
| 1 | `OP_LOADI` | `iAsBx` | A sBx R[A] := sBx | `R[A] = signed(Bx)` (`opcodeGuide.ts:20`) | `lopcodes.h:236` | `lopcodes.c:25` | `lvm.c:1244` |
| 2 | `OP_LOADF` | `iAsBx` | A sBx R[A] := (lua_Number)sBx | `R[A] = fltvalue(Bx)` (`opcodeGuide.ts:26`) | `lopcodes.h:237` | `lopcodes.c:26` | `lvm.c:1250` |
| 3 | `OP_LOADK` | `iABx` | A Bx R[A] := K[Bx] | `R[A] = K[Bx]` (`opcodeGuide.ts:32`) | `lopcodes.h:238` | `lopcodes.c:27` | `lvm.c:1256` |
| 4 | `OP_LOADKX` | `iABx` | A R[A] := K[extra arg] | `R[A] = K[extra arg]` (`opcodeGuide.ts:254`) | `lopcodes.h:239` | `lopcodes.c:28` | `lvm.c:1262` |
| 5 | `OP_LOADFALSE` | `iABC` | A R[A] := false | `R[A] = false` (`opcodeGuide.ts:44`) | `lopcodes.h:240` | `lopcodes.c:29` | `lvm.c:1269` |
| 6 | `OP_LFALSESKIP` | `iABC` | A R[A] := false; pc++ | `R[A] = false; pc++` (`opcodeGuide.ts:260`) | `lopcodes.h:241` | `lopcodes.c:30` | `lvm.c:1274` |
| 7 | `OP_LOADTRUE` | `iABC` | A R[A] := true | `R[A] = true` (`opcodeGuide.ts:38`) | `lopcodes.h:242` | `lopcodes.c:31` | `lvm.c:1280` |
| 8 | `OP_LOADNIL` | `iABC` | A B R[A], R[A+1], ..., R[A+B] := nil | `R[A] .. R[A+B] = nil` (`opcodeGuide.ts:50`) | `lopcodes.h:243` | `lopcodes.c:32` | `lvm.c:1285` |
| 9 | `OP_GETUPVAL` | `iABC` | A B R[A] := UpValue[B] | `R[A] = U[B]` (`opcodeGuide.ts:158`) | `lopcodes.h:244` | `lopcodes.c:33` | `lvm.c:1293` |
| 10 | `OP_SETUPVAL` | `iABC` | A B UpValue[B] := R[A] | `U[B] = R[A]` (`opcodeGuide.ts:164`) | `lopcodes.h:245` | `lopcodes.c:34` | `lvm.c:1299` |
| 11 | `OP_GETTABUP` | `iABC` | A B C R[A] := UpValue[B][K[C]:shortstring] | `R[A] = U[B][K[C]]` (`opcodeGuide.ts:170`) | `lopcodes.h:247` | `lopcodes.c:35` | `lvm.c:1306` |
| 12 | `OP_GETTABLE` | `iABC` | A B C R[A] := R[B][R[C]] | `R[A] = R[B][R[C]]` (`opcodeGuide.ts:176`) | `lopcodes.h:248` | `lopcodes.c:36` | `lvm.c:1317` |
| 13 | `OP_GETI` | `iABC` | A B C R[A] := R[B][C] | `R[A] = R[B][integer C]` (`opcodeGuide.ts:266`) | `lopcodes.h:249` | `lopcodes.c:37` | `lvm.c:1331` |
| 14 | `OP_GETFIELD` | `iABC` | A B C R[A] := R[B][K[C]:shortstring] | `R[A] = R[B][K[C]]` (`opcodeGuide.ts:182`) | `lopcodes.h:250` | `lopcodes.c:38` | `lvm.c:1344` |
| 15 | `OP_SETTABUP` | `iABC` | A B C UpValue[A][K[B]:shortstring] := RK(C) | `U[A][K[B]] = R[C]` (`opcodeGuide.ts:188`) | `lopcodes.h:252` | `lopcodes.c:39` | `lvm.c:1355` |
| 16 | `OP_SETTABLE` | `iABC` | A B C R[A][R[B]] := RK(C) | `R[A][R[B]] = R[C]` (`opcodeGuide.ts:194`) | `lopcodes.h:253` | `lopcodes.c:40` | `lvm.c:1368` |
| 17 | `OP_SETI` | `iABC` | A B C R[A][B] := RK(C) | `R[A][integer B] = RK(C)` (`opcodeGuide.ts:272`) | `lopcodes.h:254` | `lopcodes.c:41` | `lvm.c:1385` |
| 18 | `OP_SETFIELD` | `iABC` | A B C R[A][K[B]:shortstring] := RK(C) | `R[A][K[B]] = R[C]` (`opcodeGuide.ts:200`) | `lopcodes.h:255` | `lopcodes.c:42` | `lvm.c:1400` |
| 19 | `OP_NEWTABLE` | `ivABC` | A vB vC k R[A] := {} | `R[A] = luaH_new()` (`opcodeGuide.ts:206`) | `lopcodes.h:257` | `lopcodes.c:43` | `lvm.c:1413` |
| 20 | `OP_SELF` | `iABC` | A B C R[A+1] := R[B]; R[A] := R[B][K[C]:shortstring] | `R[A+1] = R[B]; R[A] = R[B][K[C]]` (`opcodeGuide.ts:212`) | `lopcodes.h:259` | `lopcodes.c:44` | `lvm.c:1434` |
| 21 | `OP_ADDI` | `iABC` | A B sC R[A] := R[B] + sC | `R[A] = R[B] + int(C)` (`opcodeGuide.ts:56`) | `lopcodes.h:261` | `lopcodes.c:45` | `lvm.c:1446` |
| 22 | `OP_ADDK` | `iABC` | A B C R[A] := R[B] + K[C]:number | `R[A] = R[B] + K[C]` (`opcodeGuide.ts:278`) | `lopcodes.h:263` | `lopcodes.c:46` | `lvm.c:1450` |
| 23 | `OP_SUBK` | `iABC` | A B C R[A] := R[B] - K[C]:number | `R[A] = R[B] - K[C]` (`opcodeGuide.ts:284`) | `lopcodes.h:264` | `lopcodes.c:47` | `lvm.c:1454` |
| 24 | `OP_MULK` | `iABC` | A B C R[A] := R[B] * K[C]:number | `R[A] = R[B] * K[C]` (`opcodeGuide.ts:290`) | `lopcodes.h:265` | `lopcodes.c:48` | `lvm.c:1458` |
| 25 | `OP_MODK` | `iABC` | A B C R[A] := R[B] % K[C]:number | `R[A] = R[B] % K[C]` (`opcodeGuide.ts:296`) | `lopcodes.h:266` | `lopcodes.c:49` | `lvm.c:1462` |
| 26 | `OP_POWK` | `iABC` | A B C R[A] := R[B] ^ K[C]:number | `R[A] = R[B] ^ K[C]` (`opcodeGuide.ts:302`) | `lopcodes.h:267` | `lopcodes.c:50` | `lvm.c:1467` |
| 27 | `OP_DIVK` | `iABC` | A B C R[A] := R[B] / K[C]:number | `R[A] = R[B] / K[C]` (`opcodeGuide.ts:308`) | `lopcodes.h:268` | `lopcodes.c:51` | `lvm.c:1471` |
| 28 | `OP_IDIVK` | `iABC` | A B C R[A] := R[B] // K[C]:number | `R[A] = R[B] // K[C]` (`opcodeGuide.ts:314`) | `lopcodes.h:269` | `lopcodes.c:52` | `lvm.c:1475` |
| 29 | `OP_BANDK` | `iABC` | A B C R[A] := R[B] & K[C]:integer | `R[A] = R[B] & K[C]` (`opcodeGuide.ts:320`) | `lopcodes.h:271` | `lopcodes.c:53` | `lvm.c:1480` |
| 30 | `OP_BORK` | `iABC` | A B C R[A] := R[B] \| K[C]:integer | `R[A] = R[B] \| K[C]` (`opcodeGuide.ts:326`) | `lopcodes.h:272` | `lopcodes.c:54` | `lvm.c:1484` |
| 31 | `OP_BXORK` | `iABC` | A B C R[A] := R[B] ~ K[C]:integer | `R[A] = R[B] ~ K[C]` (`opcodeGuide.ts:332`) | `lopcodes.h:273` | `lopcodes.c:55` | `lvm.c:1488` |
| 32 | `OP_SHLI` | `iABC` | A B sC R[A] := sC << R[B] | `R[A] = int(C) << R[B]` (`opcodeGuide.ts:338`) | `lopcodes.h:275` | `lopcodes.c:56` | `lvm.c:1492` |
| 33 | `OP_SHRI` | `iABC` | A B sC R[A] := R[B] >> sC | `R[A] = R[B] >> int(C)` (`opcodeGuide.ts:344`) | `lopcodes.h:276` | `lopcodes.c:57` | `lvm.c:1502` |
| 34 | `OP_ADD` | `iABC` | A B C R[A] := R[B] + R[C] | `R[A] = R[B] + R[C]` (`opcodeGuide.ts:62`) | `lopcodes.h:278` | `lopcodes.c:58` | `lvm.c:1512` |
| 35 | `OP_SUB` | `iABC` | A B C R[A] := R[B] - R[C] | `R[A] = R[B] - R[C]` (`opcodeGuide.ts:68`) | `lopcodes.h:279` | `lopcodes.c:59` | `lvm.c:1516` |
| 36 | `OP_MUL` | `iABC` | A B C R[A] := R[B] * R[C] | `R[A] = R[B] * R[C]` (`opcodeGuide.ts:74`) | `lopcodes.h:280` | `lopcodes.c:60` | `lvm.c:1520` |
| 37 | `OP_MOD` | `iABC` | A B C R[A] := R[B] % R[C] | `R[A] = R[B] % R[C]` (`opcodeGuide.ts:350`) | `lopcodes.h:281` | `lopcodes.c:61` | `lvm.c:1524` |
| 38 | `OP_POW` | `iABC` | A B C R[A] := R[B] ^ R[C] | `R[A] = R[B] ^ R[C]` (`opcodeGuide.ts:356`) | `lopcodes.h:282` | `lopcodes.c:62` | `lvm.c:1529` |
| 39 | `OP_DIV` | `iABC` | A B C R[A] := R[B] / R[C] | `R[A] = R[B] / R[C]` (`opcodeGuide.ts:80`) | `lopcodes.h:283` | `lopcodes.c:63` | `lvm.c:1533` |
| 40 | `OP_IDIV` | `iABC` | A B C R[A] := R[B] // R[C] | `R[A] = R[B] // R[C]` (`opcodeGuide.ts:362`) | `lopcodes.h:284` | `lopcodes.c:64` | `lvm.c:1537` |
| 41 | `OP_BAND` | `iABC` | A B C R[A] := R[B] & R[C] | `R[A] = R[B] & R[C]` (`opcodeGuide.ts:368`) | `lopcodes.h:286` | `lopcodes.c:65` | `lvm.c:1542` |
| 42 | `OP_BOR` | `iABC` | A B C R[A] := R[B] \| R[C] | `R[A] = R[B] \| R[C]` (`opcodeGuide.ts:374`) | `lopcodes.h:287` | `lopcodes.c:66` | `lvm.c:1546` |
| 43 | `OP_BXOR` | `iABC` | A B C R[A] := R[B] ~ R[C] | `R[A] = R[B] ~ R[C]` (`opcodeGuide.ts:380`) | `lopcodes.h:288` | `lopcodes.c:67` | `lvm.c:1550` |
| 44 | `OP_SHL` | `iABC` | A B C R[A] := R[B] << R[C] | `R[A] = R[B] << R[C]` (`opcodeGuide.ts:386`) | `lopcodes.h:289` | `lopcodes.c:68` | `lvm.c:1554` |
| 45 | `OP_SHR` | `iABC` | A B C R[A] := R[B] >> R[C] | `R[A] = R[B] >> R[C]` (`opcodeGuide.ts:392`) | `lopcodes.h:290` | `lopcodes.c:69` | `lvm.c:1558` |
| 46 | `OP_MMBIN` | `iABC` | A B C call C metamethod over R[A] and R[B] | `R[A] = metamethod(R[B], R[C])` (`opcodeGuide.ts:86`) | `lopcodes.h:292` | `lopcodes.c:70` | `lvm.c:1562` |
| 47 | `OP_MMBINI` | `iABC` | A sB C k call C metamethod over R[A] and sB | `metamethod(R[A], immediate sB)` (`opcodeGuide.ts:398`) | `lopcodes.h:293` | `lopcodes.c:71` | `lvm.c:1572` |
| 48 | `OP_MMBINK` | `iABC` | A B C k call C metamethod over R[A] and K[B] | `metamethod(R[A], K[B])` (`opcodeGuide.ts:404`) | `lopcodes.h:294` | `lopcodes.c:72` | `lvm.c:1582` |
| 49 | `OP_UNM` | `iABC` | A B R[A] := -R[B] | `R[A] = -R[B]` (`opcodeGuide.ts:92`) | `lopcodes.h:296` | `lopcodes.c:73` | `lvm.c:1592` |
| 50 | `OP_BNOT` | `iABC` | A B R[A] := ~R[B] | `R[A] = ~R[B]` (`opcodeGuide.ts:410`) | `lopcodes.h:297` | `lopcodes.c:74` | `lvm.c:1607` |
| 51 | `OP_NOT` | `iABC` | A B R[A] := not R[B] | `R[A] = not R[B]` (`opcodeGuide.ts:416`) | `lopcodes.h:298` | `lopcodes.c:75` | `lvm.c:1618` |
| 52 | `OP_LEN` | `iABC` | A B R[A] := #R[B] (length operator) | `R[A] = #R[B]` (`opcodeGuide.ts:98`) | `lopcodes.h:299` | `lopcodes.c:76` | `lvm.c:1627` |
| 53 | `OP_CONCAT` | `iABC` | A B R[A] := R[A].. ... ..R[A + B - 1] | `R[A] = R[B] .. ... .. R[C]` (`opcodeGuide.ts:104`) | `lopcodes.h:301` | `lopcodes.c:77` | `lvm.c:1632` |
| 54 | `OP_CLOSE` | `iABC` | A close all upvalues >= R[A] | `close slots >= R[A]` (`opcodeGuide.ts:422`) | `lopcodes.h:303` | `lopcodes.c:78` | `lvm.c:1640` |
| 55 | `OP_TBC` | `iABC` | A mark variable A "to be closed" | `mark R[A] to be closed` (`opcodeGuide.ts:428`) | `lopcodes.h:304` | `lopcodes.c:79` | `lvm.c:1646` |
| 56 | `OP_JMP` | `isJ` | sJ pc += sJ | `pc += sJ` (`opcodeGuide.ts:140`) | `lopcodes.h:305` | `lopcodes.c:80` | `lvm.c:1652` |
| 57 | `OP_EQ` | `iABC` | A B k if ((R[A] == R[B]) ~= k) then pc++ | `if not (R[A] == R[B]) == k then pc++` (`opcodeGuide.ts:110`) | `lopcodes.h:306` | `lopcodes.c:81` | `lvm.c:1656` |
| 58 | `OP_LT` | `iABC` | A B k if ((R[A] < R[B]) ~= k) then pc++ | `if (R[A] < R[B]) ~= k then pc++` (`opcodeGuide.ts:116`) | `lopcodes.h:307` | `lopcodes.c:82` | `lvm.c:1664` |
| 59 | `OP_LE` | `iABC` | A B k if ((R[A] <= R[B]) ~= k) then pc++ | `if (R[A] <= R[B]) ~= k then pc++` (`opcodeGuide.ts:122`) | `lopcodes.h:308` | `lopcodes.c:83` | `lvm.c:1668` |
| 60 | `OP_EQK` | `iABC` | A B k if ((R[A] == K[B]) ~= k) then pc++ | `if R[A] == K[B] ~= k then skip next` (`opcodeGuide.ts:434`) | `lopcodes.h:310` | `lopcodes.c:84` | `lvm.c:1672` |
| 61 | `OP_EQI` | `iABC` | A sB k if ((R[A] == sB) ~= k) then pc++ | `if R[A] == int(sB) ~= k then skip next` (`opcodeGuide.ts:440`) | `lopcodes.h:311` | `lopcodes.c:85` | `lvm.c:1680` |
| 62 | `OP_LTI` | `iABC` | A sB k if ((R[A] < sB) ~= k) then pc++ | `if R[A] < int(sB) ~= k then skip next` (`opcodeGuide.ts:446`) | `lopcodes.h:312` | `lopcodes.c:86` | `lvm.c:1693` |
| 63 | `OP_LEI` | `iABC` | A sB k if ((R[A] <= sB) ~= k) then pc++ | `if R[A] <= int(sB) ~= k then skip next` (`opcodeGuide.ts:452`) | `lopcodes.h:313` | `lopcodes.c:87` | `lvm.c:1697` |
| 64 | `OP_GTI` | `iABC` | A sB k if ((R[A] > sB) ~= k) then pc++ | `if R[A] > int(sB) ~= k then skip next` (`opcodeGuide.ts:458`) | `lopcodes.h:314` | `lopcodes.c:88` | `lvm.c:1701` |
| 65 | `OP_GEI` | `iABC` | A sB k if ((R[A] >= sB) ~= k) then pc++ | `if R[A] >= int(sB) ~= k then skip next` (`opcodeGuide.ts:464`) | `lopcodes.h:315` | `lopcodes.c:89` | `lvm.c:1705` |
| 66 | `OP_TEST` | `iABC` | A k if (not R[A] == k) then pc++ | `if (truthy(R[A]) ~= k) then pc++` (`opcodeGuide.ts:128`) | `lopcodes.h:317` | `lopcodes.c:90` | `lvm.c:1709` |
| 67 | `OP_TESTSET` | `iABC` | A B k if (not R[B] == k) then pc++ else R[A] := R[B] | `if (truthy(R[B]) == k) R[A] = R[B] else pc++` (`opcodeGuide.ts:134`) | `lopcodes.h:318` | `lopcodes.c:91` | `lvm.c:1715` |
| 68 | `OP_CALL` | `iABC` | A B C R[A], ... ,R[A+C-2] := R[A](R[A+1], ... ,R[A+B-1]) | `R[A..] = call(R[A], args...)` (`opcodeGuide.ts:218`) | `lopcodes.h:320` | `lopcodes.c:92` | `lvm.c:1726` |
| 69 | `OP_TAILCALL` | `iABC` | A B C k return R[A](R[A+1], ... ,R[A+B-1]) | `tail call R[A] with args...` (`opcodeGuide.ts:224`) | `lopcodes.h:321` | `lopcodes.c:93` | `lvm.c:1743` |
| 70 | `OP_RETURN` | `iABC` | A B C k return R[A], ... ,R[A+B-2] | `return R[A] .. R[A+B-2]` (`opcodeGuide.ts:230`) | `lopcodes.h:323` | `lopcodes.c:94` | `lvm.c:1769` |
| 71 | `OP_RETURN0` | `iABC` | return | `return` (`opcodeGuide.ts:470`) | `lopcodes.h:324` | `lopcodes.c:95` | `lvm.c:1791` |
| 72 | `OP_RETURN1` | `iABC` | A return R[A] | `return R[A]` (`opcodeGuide.ts:476`) | `lopcodes.h:325` | `lopcodes.c:96` | `lvm.c:1808` |
| 73 | `OP_FORLOOP` | `iABx` | A Bx update counters; if loop continues then pc-=Bx; | `R[A+3] += R[A+2]; if R[A+3] <= R[A+1] then pc -= Bx` (`opcodeGuide.ts:152`) | `lopcodes.h:327` | `lopcodes.c:97` | `lvm.c:1837` |
| 74 | `OP_FORPREP` | `iABx` | A Bx — check values and prepare counters; if not to run then pc+=Bx+1 | `prepare numeric for loop; pc += Bx` (`opcodeGuide.ts:146`) | `lopcodes.h:328` | `lopcodes.c:98` | `lvm.c:1855` |
| 75 | `OP_TFORPREP` | `iABx` | A Bx create upvalue for R[A + 3]; pc+=Bx | `prepare generic-for closing slot and jump` (`opcodeGuide.ts:482`) | `lopcodes.h:331` | `lopcodes.c:99` | `lvm.c:1862` |
| 76 | `OP_TFORCALL` | `iABC` | A C R[A+4], ... ,R[A+3+C] := R[A](R[A+1], R[A+2]); | `R[A+4..] = R[A](R[A+1], R[A+2])` (`opcodeGuide.ts:488`) | `lopcodes.h:332` | `lopcodes.c:100` | `lvm.c:1881` |
| 77 | `OP_TFORLOOP` | `iABx` | A Bx if R[A+2] ~= nil then { R[A]=R[A+2]; pc -= Bx } | `if R[A+3] ~= nil then pc -= Bx` (`opcodeGuide.ts:494`) | `lopcodes.h:333` | `lopcodes.c:101` | `lvm.c:1900` |
| 78 | `OP_SETLIST` | `ivABC` | A vB vC k R[A][vC+i] := R[A+i], 1 <= i <= vB | `R[A][C+i] = R[A+i]` (`opcodeGuide.ts:500`) | `lopcodes.h:335` | `lopcodes.c:102` | `lvm.c:1907` |
| 79 | `OP_CLOSURE` | `iABx` | A Bx R[A] := closure(KPROTO[Bx]) | `R[A] = closure(Proto[Bx])` (`opcodeGuide.ts:236`) | `lopcodes.h:337` | `lopcodes.c:103` | `lvm.c:1935` |
| 80 | `OP_VARARG` | `iABC` | A B C k R[A], ..., R[A+C-2] = varargs | `R[A..] = varargs` (`opcodeGuide.ts:242`) | `lopcodes.h:339` | `lopcodes.c:104` | `lvm.c:1942` |
| 81 | `OP_GETVARG` | `iABC` | A B C R[A] := R[B][R[C]], R[B] is vararg parameter | `R[A] = R[B][R[C]]` (`opcodeGuide.ts:506`) | `lopcodes.h:341` | `lopcodes.c:105` | `lvm.c:1949` |
| 82 | `OP_ERRNNIL` | `iABx` | A Bx raise error if R[A] ~= nil (K[Bx - 1] is global name) | `if R[A] ~= nil then error(global name)` (`opcodeGuide.ts:512`) | `lopcodes.h:343` | `lopcodes.c:106` | `lvm.c:1955` |
| 83 | `OP_VARARGPREP` | `iABC` | (adjust varargs) | `adjust vararg frame` (`opcodeGuide.ts:248`) | `lopcodes.h:345` | `lopcodes.c:107` | `lvm.c:1961` |
| 84 | `OP_EXTRAARG` | `iAx` | Ax extra (larger) argument for previous opcode | `Ax = extra instruction argument` (`opcodeGuide.ts:518`) | `lopcodes.h:347` | `lopcodes.c:108` | `lvm.c:1970` |

## Dispatch shortcuts and extension-word evidence

- **Arithmetic/bitwise fast path and fallback:** `lopcodes.h:362-364` says MMBIN variants follow arithmetic/bitwise operations and are skipped on success; fast/fallback cases are at `lvm.c:1446-1590`. MMBIN variants are dispatch targets that commonly serve as fallback continuations.
- **Consumed extension words:** LOADKX reads/increments past EXTRAARG (`lvm.c:1262-1268`); NEWTABLE combines it for array size (`lvm.c:1413-1432`); SETLIST conditionally combines it for list index (`lvm.c:1907-1933`). Definition notes: `lopcodes.h:379-388`. EXTRAARG case: `lvm.c:1970`; a data word is consumed by its producer in a well-formed stream.
- **Other PC behavior:** LFALSESKIP increments PC (`lopcodes.h:241`, `lvm.c:1274`); comparisons/tests conditionally skip the next jump (`lopcodes.h:393-400`, `lvm.c:1656-1724`); loop PC movement: `lvm.c:1837-1905`; finish/yield continuation cases: `lvm.c:867-901`.
- **OpMode flags:** low 3 bits are format; A-write, test, IT, OT, MM flags are bits 3–7 (`lopcodes.h:415-430`). `luaP_isIT` special cases SETLIST/VARARGPREP (`lopcodes.c:115-129`); `luaP_isOT` handles open-result operations (`lopcodes.h:433-438`).

## Cross-check and exceptions

- `viz/specs/features/05-disassembler.md:3-5` requires exactly 85 joined opcode entries; `viz/specs/acceptance.md:41` calls out dispatch shortcuts and critical cases.
- Existing tests assert every generated opcode has a guide explanation/C symbol (`viz/src/engine/opcodeGuide.test.ts:20-30`) and register access without unknown fallback (`viz/src/engine/registerAccess.test.ts:24-30`). Their imported `viz/src/generated/opcodes.json` fixture was not separately reviewed in this pass.
- Mechanical join: all 85 rows matched ordinal/name and an exact mode initializer in `lopcodes.c`, and all 85 matched a `luaV_execute` case label; each mode string was also compared against its initializer. All 85 names matched explicit guide entries and each row records the literal guide expression/source line. `OP_FORPREP` definition spans `lopcodes.h:328-329` and is joined here. No missing enum, mode, handler, or explicit guide entry was found.
- **Known semantic discrepancy requiring reconciliation:** `OP_TFORLOOP`’s header comment says test `R[A+2]` (`lopcodes.h:333`), while the effective VM handler tests `ra + 3` (`lvm.c:1900-1904`) and the explicit guide expression says `R[A+3]` (`opcodeGuide.ts:494`). The guide agrees with executable C here; the header definition text is inconsistent and should not be silently treated as the effective behavior.
- **Remaining semantic-review gap:** the guide-expression join verifies presence and captures literal expressions, not the truth of all guide summaries or all register/PC effects. Helper-level paths (notably metamethod and yielding/closing, dynamic top/count cases, loop preparation, continuation behavior, and error paths) have not received a per-opcode semantic audit in this artifact. Consult each cited `lvm.c` case and its called helpers; tests cited above check coverage, not semantic equivalence. The generated test fixture was not independently reviewed.
