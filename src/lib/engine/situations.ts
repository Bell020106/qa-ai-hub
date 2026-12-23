import { bestOf, extractBounds, rateTable, ROUNDING, stagesOf, feeHours, toNumber } from "./bounds";
import { plainTone } from "./tone";

// ─────────────────────────────────────────────────────────────
// 숫자 경계가 없는 규칙의 시험 상황
// "잔여 연차보다 많이", "시작일 전날까지", "날짜가 겹치면", "매년 12월 31일에",
// "반차는 0.5일, 반반차는 0.25일"처럼 말로 적힌 기준을 실제 데이터로 바꾼다.
// ─────────────────────────────────────────────────────────────

export interface Situation {
  label: string;
  value: string;
  /** 규칙(금지·문구 포함)이 적용되는 쪽인가 */
  applies: boolean;
  /** 기획서로는 알 수 없어 PM 답변이 오면 그 답으로 확인할 상황 */
  open?: boolean;
  /** 비우면 applies에 따라 규칙 문장으로 만든다 */
  expected?: string;
}
export interface Situations {
  axis: "경계값" | "정상";
  note: string;
  points: Situation[];
  /** 기준을 벗어났을 때의 동작을 PM에게 물어야 하는가 */
  ask?: string;
}

/** 받침에 맞는 조사 */
/** ㄹ 받침 뒤에는 "으로"가 아니라 "로"가 온다 (거절로, 다른 날로) */
export const josa = (word: string, withFinal: string, without: string) => { const c = word.charCodeAt(word.length - 1) - 0xac00; return word + (c >= 0 && c % 28 && !(c % 28 === 8 && withFinal === "으로") ? withFinal : without); };

const MORE = /^(많|크|큰|높|길|늦)/;
const TIMELY = /^(늦|이르|빠르|일찍)/;

/** "주문: 산지가 다르면 …"처럼 목록 제목이 앞에 붙은 문장에서 제목을 뗀다 */
export const withoutLabel = (text: string) => text.replace(/^[^:："]{1,20}[:：]\s+(?=.{6,}(?:다|요|함|음)\.?$)/, "");

/** 규칙은 "한다"로 쓴 문장에 맞춰 두었으니 말투를 맞춰 찾고, 없으면 붙은 제목을 떼고 다시 찾는다 */
export function situationsOf(text: string, platform?: string): Situations | undefined {
  const said = plainTone(text);
  // "깎아준다"처럼 붙여 써도 "깎아 준다"로 읽는다
  const spaced = said.replace(/(?<=[가-힣])(?=(?:준다|둔다)(?![가-힣]))/g, " ").replace(/ {2,}/g, " ");
  for (const t of new Set([said, spaced, withoutLabel(said), withoutLabel(spaced), text])) {
    const found = casesOf(t, platform);
    if (found) return found;
  }
  return undefined;
}

function casesOf(text: string, platform?: string): Situations | undefined {
  const within = periodCount(text) ?? groupLimit(text) ?? freeUpTo(text) ?? lateFee(text) ?? discountUpTo(text) ?? gatherBy(text) ?? keepThenDelete(text) ?? pileUp(text) ?? perHour(text) ?? withMe(text) ?? noHandOver(text) ?? endsWhenShut(text) ?? payForDamage(text) ?? watchToEnd(text) ?? missedWeekday(text) ?? keepForFamily(text) ?? answerFromPhoto(text) ?? firstNeedsTalk(text) ?? onlyOnDays(text) ?? untilWeekday(text) ?? extendByClosed(text) ?? skipNoShow(text) ?? callInTurn(text) ?? dailyDigest(text) ?? buzzWhenReady(text) ?? closeWhenOut(text) ?? movesOnMap(text) ?? nearFavorite(text) ?? dueDayOfMonth(text) ?? giveEach(text) ?? quietOnWeather(text) ?? takeOverIdle(text) ?? awayNotify(text) ?? monthsOnly(text) ?? undoTap(text) ?? showDecimals(text) ?? reachGoalWins(text) ?? moveKeepsTime(text) ?? baseFeeFirst(text) ?? showByHeadcount(text) ?? notLentUntilFixed(text) ?? freeAfterVisits(text) ?? freeHourWithDrink(text) ?? payAfterHours(text) ?? buyersOnly(text) ?? banAfterAbsences(text) ?? offAndPoint(text) ?? keepOneWeek(text) ?? comeWithParent(text) ?? onlySoMany(text) ?? depositFromFee(text) ?? discardAfterMonths(text) ?? takesWeeks(text) ?? rewardForReview(text) ?? halfAfterHour(text) ?? chargeIfKept(text) ?? warnIngredient(text) ?? pickLevel(text) ?? orderAtLeastKinds(text) ?? opensWhenGathered(text) ?? rankByMost(text) ?? changesEveryWeeks(text) ?? shareTickets(text) ?? againEveryMonths(text) ?? lessonFirst(text) ?? failAtOnce(text) ?? payInParts(text) ?? deductFrom(text) ?? retryAfterDays(text) ?? fillHoursFirst(text) ?? passBeforeClass(text) ?? askToPromote(text) ?? deleteAfter(text) ?? pickSome(text) ?? textDayBefore(text) ?? depositConfirms(text) ?? hourPerTeam(text) ?? bookDaysAhead(text) ?? prizeForBiggest(text) ?? rentPerDay(text) ?? noWaitForLate(text) ?? noRideWithout(text) ?? leavesAt(text) ?? firstComePicks(text) ?? cancelByWeather(text) ?? needsPeople(text) ?? prizeByGroup(text) ?? certAfterFinish(text) ?? timeLimitRide(text) ?? recordEachDistance(text) ?? giveAgainIfLost(text) ?? mailBefore(text) ?? sizeWhenApply(text) ?? switchOnceAfter(text) ?? closeBeforeEvent(text) ?? callIfNotPicked(text) ?? pickupChanges(text) ?? textOnArrive(text) ?? noOthersFace(text) ?? keepThenReturn(text) ?? sendWorkPhoto(text) ?? alertWhenOut(text) ?? chargedApart(text) ?? makeUpByNextMonth(text) ?? timesInMonth(text) ?? stopClockIf(text) ?? priceAfterHour(text) ?? bestInMonth(text) ?? fixIfWrong(text) ?? countedByItself(text) ?? lendBySize(text) ?? comeInTime(text) ?? queueIfFull(text) ?? throwsPerGame(text) ?? photoBefore(text) ?? runsPerCoin(text) ?? againIfRain(text) ?? shareInFamily(text) ?? oneMoreOnPack(text) ?? savedForNext(text) ?? noFeeIfRain(text) ?? tellIfForecast(text) ?? bookByStep(text) ?? holdLostThings(text) ?? noExitUnpaid(text) ?? pickFreeSpot(text) ?? tellNearTurn(text) ?? nowValueEach(text) ?? freeAfterBuys(text) ?? payAllAtExit(text) ?? fewPerHead(text) ?? payForLost(text) ?? minorAtNight(text) ?? extraEachHour(text) ?? lastOneLeaves(text) ?? waitNextIfFull(text) ?? comesEvery(text) ?? callForLost(text) ?? stepFreeWay(text) ?? nearestPlace(text) ?? nameByVote(text) ?? timesADay(text) ?? scanToRead(text) ?? lendForId(text) ?? groupOffFrom(text) ?? halfIfRain(text) ?? noEntryBeforeClose(text) ?? moneyEaten(text) ?? giveBackOnStop(text) ?? callStaffIfBroken(text) ?? linkOnShare(text) ?? onlySelfPlays(text) ?? findByFirstLetters(text) ?? moveQueued(text) ?? offWhenEmpty(text) ?? leftForNext(text) ?? countForMoney(text) ?? bonusAtScore(text) ?? comesOutBetween(text) ?? noOrderOnRest(text) ?? feeRateOf(text) ?? discountForReview(text) ?? payAgainLater(text) ?? feePerOrigin(text) ?? cheaperKind(text) ?? soldOutTag(text) ?? noRefundFor(text) ?? replyWithin(text) ?? nextDayAfterEnd(text) ?? shownIfBothApprove(text) ?? scanForSeat(text) ?? strikeDone(text) ?? halfPriceFor(text) ?? oneUsePaper(text) ?? payAtLeast(text) ?? pricierIn(text) ?? keepGap(text) ?? perPlaceADay(text) ?? sosWithPlace(text) ?? replaceIfSick(text) ?? minPeopleToOpen(text) ?? freeLendTo(text) ?? freeSwapTimes(text) ?? lateFeeAnHour(text) ?? suggestFromBody(text) ?? refreshWhile(text) ?? eachOpenClosed(text) ?? warnOnEnter(text) ?? reissueTimes(text) ?? onlyBoughtDay(text) ?? applyThenApprove(text) ?? oneLeadConsent(text) ?? splitAmongMany(text) ?? deductAwayDay(text) ?? digestAt(text) ?? callAtOnce(text) ?? oneOfChoices(text) ?? lengthAndWarn(text) ?? bookByDayBefore(text) ?? rateNextDayOnce(text) ?? feeEvenIfNot(text) ?? adviseNewIfHalf(text) ?? paidIfOwnFault(text) ?? freeWithinYears(text) ?? phoneHiddenAfter(text) ?? cancelIfAbsent(text) ?? etaOnDepart(text) ?? weekendExtra(text) ?? oneOpenAtATime(text) ?? hourSlots(text) ?? photoIfUnknown(text) ?? streakGift(text) ?? hideBadWords(text) ?? notifyOnPost(text) ?? goneWithCancel(text) ?? drawRandom(text) ?? onePerBuy(text) ?? refreshToBack(text) ?? onlyMembersUpTo(text) ?? joinOrder(text) ?? oneAccount(text) ?? yearRenew(text) ?? weeklyPhotos(text) ?? whoDidIt(text) ?? moveAndMute(text) ?? decimalStep(text) ?? seasonTimes(text) ?? rainQuiet(text) ?? snoozeDay(text) ?? nextAfterDone(text) ?? dayAlarm(text) ?? numberedName(text) ?? suggestSome(text) ?? freeForThem(text) ?? birthToOpen(text) ?? besideLast(text) ?? outOfRange(text) ?? openAfterDays(text) ?? allThenShow(text) ?? ticketAhead(text) ?? byTheEve(text) ?? tellSome(text) ?? pickNeeds(text) ?? fastFrom(text) ?? minusRepair(text) ?? giveBackIn(text) ?? tellAhead(text) ?? nightsAMonth(text) ?? needTwoOk(text) ?? swapIfAccepted(text) ?? photoToAdd(text) ?? lateFeeADay(text) ?? dueDay(text) ?? daysLived(text) ?? splitEven(text) ?? whoWhenLog(text) ?? notBelowZero(text) ?? mustPick(text) ?? leftOff(text) ?? expiredSale(text) ?? newCode(text) ?? diffRed(text) ?? scanItem(text) ?? fromYesterday(text) ?? boxUnit(text) ?? askTwice(text) ?? onBoard(text) ?? agedWith(text) ?? perTeamTimes(text) ?? noRefundToday(text) ?? perTeam(text) ?? noShowBefore(text) ?? perHeadRow(text) ?? keepingFee(text) ?? eitherUntil(text) ?? eitherEvery(text) ?? arrivalDay(text) ?? needConsent(text) ?? sumOfTwo(text) ?? loadPast(text) ?? bookGrid(text) ?? freeCancelBy(text) ?? payOnArrival(text) ?? sameDayDrop(text) ?? proxyCode(text) ?? showId(text) ?? hiddenPhoto(text) ?? similarFound(text) ?? bothInputs(text) ?? keepThenMove(text) ?? waitNumber(text) ?? dayOnly(text) ?? comeBack(text) ?? onceAYear(text) ?? buyIfNone(text) ?? babyFree(text) ?? perGuardian(text) ?? withGuardian(text) ?? overtimeFee(text) ?? doneOnly(text) ?? onlyAfter(text) ?? claimWith(text) ?? changeOnce(text) ?? payDouble(text) ?? refundOrNot(text) ?? depositRest(text) ?? overOne(text) ?? dayRaise(text) ?? repliesUpTo(text) ?? stepFee(text) ?? shownAfter(text) ?? changeUntil(text) ?? remindLeft(text) ?? proxyPaper(text) ?? secretVote(text) ?? openSpan(text) ?? needAll(text) ?? perShare(text) ?? lockedAfter(text) ?? pickOne(text) ?? majority(text) ?? fraction(text) ?? bestOfRecent(text) ?? strokeRange(text) ?? paidPart(text) ?? sameDayMax(text) ?? partyFee(text) ?? eveUntil(text) ?? feeSpan(text) ?? codeDigits(text) ?? closedShift(text) ?? lastEntry(text) ?? freeAges(text) ?? groupFrom(text) ?? deleteApi(text) ?? webhookRetry(text) ?? idempotent(text) ?? clampTo(text) ?? cursorPage(text) ?? tooMany(text) ?? tokenAuth(text) ?? yearRange(text) ?? sleepLog(text) ?? addByStep(text) ?? callAfterFall(text) ?? zeroAtNight(text) ?? keptApart(text) ?? notWorn(text) ?? everyScreen(text) ?? dayTotal(text) ?? quietWhile(text) ?? groupRepeat(text) ?? twoApprove(text) ?? mustPress(text) ?? pushBack(text) ?? offlineView(text) ?? manyCurrencies(text) ?? splitBill(text) ?? shareWith(text) ?? allBut(text) ?? scanToOpen(text) ?? liveCount(text) ?? nextBooked(text) ?? almostOver(text) ?? swapSoldOut(text) ?? noticeAhead(text) ?? eachOwn(text) ?? chargeResume(text) ?? spacedDays(text) ?? forgotten(text) ?? baseThenStep(text) ?? undoWithin(text) ?? afterTyping(text) ?? everyDistance(text) ?? streak(text) ?? batteryLeft(text) ?? plainOver(text) ?? shorterThan(text) ?? longPress(text) ?? adultOnly(text) ?? rental(text) ?? everyHoursFree(text) ?? recentFirst(text) ?? notTaken(text) ?? sameAgain(text) ?? chargeUnit(text) ?? sumPerDay(text) ?? withinOne(text) ?? dailyFill(text) ?? sumOver(text) ?? sameDayCutoff(text) ?? exactDigits(text) ?? laterThan(text) ?? noSuchDay(text) ?? offRoute(text) ?? keepLatest(text) ?? scrollSpan(text) ?? gradeBands(text);
  if (within) return within;
  if (extractBounds(text).length || /^(GET|POST|PUT|PATCH|DELETE) \//.test(text)) return undefined;
  const best = bestOf(text);
  if (best) return { axis: "정상", note: best.label, points: [{ ...best, applies: true }] };
  return remind(text) ?? pickOnlyOne(text) ?? everyGap(text) ?? opensAt(text) ?? noSpace(text) ?? nearestFew(text) ?? langFallback(text) ?? isoDate(text) ?? butWhen(text) ?? notOnDay(text) ?? priceRow(text) ?? swappedTell(text) ?? waitTurn(text) ?? passTest(text) ?? halfOf(text) ?? monthEnd(text) ?? hideWho(text) ?? leftAtDoor(text) ?? changedRoute(text) ?? lastRun(text) ?? markedFirst(text) ?? dueToChange(text) ?? inviteOthers(text) ?? stuckHelp(text) ?? whenFull(text) ?? bookedStart(text) ?? drawZone(text) ?? spotlight(text) ?? reconnects(text) ?? tellAll(text) ?? passOn(text) ?? oneAtOnce(text) ?? offYetUsed(text) ?? mustApprove(text) ?? oneLetterOff(text) ?? setAmount(text) ?? bulkFile(text) ?? leaveMidway(text) ?? shuffled(text) ?? mergeSame(text) ?? piledIn(text) ?? sendsProof(text) ?? allTaken(text) ?? shutLocks(text) ?? doneOpens(text) ?? stateColors(text) ?? bySensor(text) ?? askAfter(text) ?? findIn(text) ?? periodOver(text) ?? otherDevice(text) ?? tapSide(text) ?? lastSeen(text) ?? reflow(text) ?? handOver(text) ?? blankTitle(text) ?? dragOrder(text) ?? allChildren(text) ?? swipeAway(text) ?? pastDue(text) ?? doneMoves(text) ?? toggleKept(text) ?? leftAlone(text) ?? readAloud(text) ?? copyIt(text) ?? downloadedUse(text) ?? autoDetect(text) ?? swapTwo(text) ?? keepOne(text) ?? minSec(text) ?? turnsFree(text) ?? topFew(text) ?? goNext(text) ?? resumeAt(text) ?? pinTop(text) ?? paidOnly(text) ?? afterReview(text) ?? hiddenFromBlocked(text) ?? mutual(text) ?? notOnDays(text) ?? shownOnDay(text) ?? regionFee(text) ?? inOrder(text) ?? lunarDay(text) ?? dragDay(text) ?? thisOrAll(text) ?? repeatKinds(text) ?? replyOneOf(text) ?? quieter(text) ?? bySun(text) ?? avoidWhenOn(text) ?? gpsLost(text) ?? widgetEvery(text) ?? raisedCleared(text) ?? lastKnown(text) ?? tempUnit(text) ?? minusSign(text) ?? offAtFirst(text) ?? sharedCard(text) ?? copied(text) ?? dDay(text) ?? ownPassword(text) ?? noRepeat(text) ?? earphones(text) ?? phoneCall(text) ?? checkIn(text) ?? oneDevice(text) ?? everyNth(text) ?? onlyLetters(text) ?? toggled(text) ?? blockBoth(text) ?? vanishAfter(text) ?? rankCut(text) ?? allAgree(text) ?? tieBreak(text) ?? eachCase(text) ?? everyFew(text) ?? decimals(text) ?? weeklyAt(text) ?? dayWord(text) ?? firstOnly(text) ?? oneSlot(text) ?? onePer(text) ?? dayBeforeAt(text) ?? onlyToday(text) ?? lateBy(text) ?? waitSpan(text) ?? nthTime(text) ?? closed(text) ?? collect(text) ?? zoneSpeed(text) ?? meter(text) ?? nightFee(text) ?? retries(text) ?? fromNext(text) ?? firstThen(text) ?? fromNth(text) ?? rates(text) ?? sameDay(text) ?? staged(text) ?? irreversible(text) ?? resend(text) ?? blocked(text) ?? midnight(text) ?? localTime(text) ?? viewOnly(text) ?? muted(text) ?? rates(text) ?? closing(text) ?? onlyVia(text) ?? onlyFormat(text) ?? zero(text) ?? rounding(text) ?? thresholds(text) ?? lastMinutes(text) ?? unreached(text) ?? holidayRate(text) ?? reached(text) ?? relative(text) ?? limit(text) ?? eve(text) ?? untilEvent(text) ?? during(text) ?? masked(text) ?? killed(text, platform) ?? despite(text) ?? overlap(text) ?? yearly(text) ?? weekday(text) ?? holiday(text) ?? choices(text) ?? bonusRate(text) ?? groupRate(text) ?? perUnit(text) ?? items(text) ?? message(text) ?? onOff(text);
}

/** "복용 기록은 당일 자정까지만 고칠 수 있다" */
function midnight(text: string): Situations | undefined {
  const m = text.match(/(당일|그날|오늘|다음 ?날)\s*(?:밤 )?(?:자정|24시|24:00|밤 12시)까지/);
  if (!m) return undefined;
  const next = /다음/.test(m[1]);
  const [last, after] = next ? ["다음 날 23:59", "이틀 뒤 00:00"] : ["당일 23:59", "다음 날 00:00"];
  return { axis: "경계값", note: m[0], ask: `"${m[0]}"를 벗어나면(예: ${after})`, points: [
    { label: "자정 직전", value: last, applies: true },
    { label: "자정", value: after, applies: false },
    { label: "자정 전에 열어 두고 자정 뒤에 저장", value: `${last}에 화면을 열고 ${after}에 저장`, applies: false },
  ] };
}

/** "해외에서는 현지 시각을 기준으로 알림을 보낸다" */
function localTime(text: string): Situations | undefined {
  if (!/(현지|그 나라)\s?(시각|시간)/.test(text)) return undefined;
  return { axis: "경계값", note: "시간대가 바뀔 때", points: [
    { label: "시간대가 다른 곳", value: "기기 시간대를 뉴욕(한국보다 14시간 느림, 서머타임 13시간)으로 바꾼 상태", applies: true },
    { label: "날짜가 달라지는 시각", value: "한국은 1월 2일 09:00, 뉴욕은 1월 1일 19:00", applies: true, expected: "현지 날짜인 1월 1일을 기준으로 처리된다" },
    { label: "이동 중에 시간대가 바뀜", value: "그날 처리를 마친 뒤 시간대를 한국에서 뉴욕으로 바꾼 상태", applies: true, expected: "이미 처리한 것이 한 번 더 일어나거나 빠지지 않는다" },
  ] };
}

/** "보호자는 기록을 볼 수 있지만 고칠 수는 없다": 되는 쪽과 막히는 쪽 */
function viewOnly(text: string): Situations | undefined {
  const m = text.match(/^(?:([가-힣]{2,8})[은는]\s+)?(.{1,30}?[가-힣]) 수 (?:있지만|있으나|있고,?)\s*(.{1,25}?[가-힣]) 수(?:는)? 없/);
  if (!m || /"|\d/.test(text)) return undefined;
  const who = m[1] ? `${m[1]} 계정으로 ` : "";
  return { axis: "경계값", note: "되는 것과 안 되는 것", points: [
    { label: "허용된 동작", value: `${who}${m[2]} 때`, applies: false, expected: `${m[2]} 수 있다` },
    { label: "막힌 동작", value: `${who}${m[3]} 때`, applies: true, expected: `${m[3]} 수 없고 데이터가 바뀌지 않는다` },
    { label: "화면을 거치지 않고 시도", value: `${who}주소를 직접 열거나 요청을 직접 보내 ${m[3]} 때`, applies: true, expected: `${m[3]} 수 없고 데이터가 바뀌지 않는다` },
  ] };
}

/** "휴대폰이 무음이어도 알림 소리가 난다" */
function muted(text: string): Situations | undefined {
  const m = text.match(/(무음|진동|방해 ?금지|절전)(?: ?모드)?(?:이어도|여도|이더라도|일 때도|에서도|상태에서도)\s+([^".]+)/);
  if (!m) return undefined;
  return { axis: "정상", note: "소리·절전 설정마다", points: ["소리 켬", "무음", "진동", "방해 금지", "절전 모드"].map((v) => ({ label: v, value: `휴대폰 설정: ${v}`, applies: true, expected: v === "소리 켬" || v.replace(/ /g, "").startsWith(m[1].replace(/ /g, "")) ? m[2].trim() : `${m[2].trim()} (기획서에 이 설정은 적혀 있지 않아 PM 확인 필요)` })) };
}

/** 취소 수수료표: 구간마다 처음과 끝, 표에 없는 날 */
function rates(text: string): Situations | undefined {
  const t = rateTable(text);
  if (!t) return undefined;
  const at = (n: number) => `${t.base ? `${t.base} ` : ""}${n === 0 && t.unit === "일" ? "당일" : `${n}${t.unit} 전`}`;
  const says = (r: string) => (/^\d/.test(r) ? `${josa(t.name, "이", "가")} ${josa(r.replace("%", "퍼센트"), "으로", "로").replace("퍼센트", "%")} 계산된다` : r === "불가" ? `${josa(t.name, "이", "가")} 되지 않는다` : `${josa(t.name, "이", "가")} ${r}${/음$/.test(r) ? "이다" : josa(r, "이다", "다").slice(r.length)}`);
  const points = t.rows.flatMap((r) => (r.from === Infinity ? [r.to + 1, r.to] : r.from === r.to ? [r.to] : [r.from, r.to]).map((n) => ({ label: `${at(n)}: ${r.result}`, value: at(n), applies: true, expected: says(r.result) })));
  const gaps = t.gaps.map(([a, b]) => (a === b ? at(a) : `${at(a)}부터 ${at(b)}`));
  return { axis: "경계값", note: `${t.name} 구간 ${t.rows.length}개`, points: [...points, ...gaps.map((g) => ({ label: `${g}: 표에 없음`, value: g, applies: false }))], ...(gaps.length && { ask: `"${t.name}" 표에 ${josa(gaps.join(", "), "이", "가")} 없습니다. 이때는` }) };
}

/** "예매는 공연 시작 1시간 전에 마감된다" */
function closing(text: string): Situations | undefined {
  const m = text.match(/((?:[가-힣]+\s)?(?:시작|출발|개장|개강|마감|진료|입실))\s*(\d+)\s*(분|시간|일)\s*전에\s*(?:자동으로 )?(?:마감|종료|닫|끝)/);
  if (!m) return undefined;
  const [, base, n, unit] = m;
  const step = { 분: "1초", 시간: "1분", 일: "1분" }[unit]!;
  return { axis: "경계값", note: `${base} ${n}${unit} 전 마감`, points: [
    { label: "마감 직전", value: `${base} ${n}${unit} ${step} 전`, applies: false, expected: "아직 마감되지 않아 이용할 수 있다" },
    { label: "마감 시각", value: `정확히 ${base} ${n}${unit} 전`, applies: true, expected: "마감되어 더 진행되지 않는다" },
    { label: "마감 전에 시작해 마감 뒤에 끝냄", value: `마감 ${step} 전에 화면을 열어 두고 마감 뒤에 확정`, applies: true, expected: "마감되어 더 진행되지 않는다" },
  ] };
}

/** "휠체어석은 전화로만 예매할 수 있다" */
function onlyVia(text: string): Situations | undefined {
  const m = text.match(/([가-힣A-Za-z]+?)으?로만\s+([가-힣]+)할 수 있/);
  if (!m || !/^(전화|방문|현장|앱|웹|온라인|오프라인|창구|매장|메일|이메일|우편|카드|현금|포인트|계좌이체|PC|모바일)$/.test(m[1])) return undefined;
  const via = josa(m[1], "으로", "로").replace(/([ㄹ일])으로$/, "$1로");
  return { axis: "경계값", note: `${via}만 ${m[2]}`, points: [
    { label: `${via} ${m[2]}`, value: `${via} ${m[2]}`, applies: true },
    { label: "다른 방법으로 시도", value: `${m[1]} 말고 다른 방법으로 ${m[2]} 시도`, applies: false, expected: `${m[2]}되지 않고 ${via} ${m[2]}하라는 안내가 보인다` },
  ] };
}

/** "문서는 PDF로만 내려받을 수 있다" */
function onlyFormat(text: string): Situations | undefined {
  const m = text.match(/(PDF|CSV|HWP|JPG|PNG|ZIP|엑셀|워드|한글)(?: ?(?:파일|형식))?(?:으로|로)만\s+([가-힣]+(?:할|을|를|올릴|볼)) 수 있/i);
  if (!m) return undefined;
  const [, format, act] = m;
  return { axis: "경계값", note: `${format}로만`, points: [
    { label: `${format} 형식`, value: `${format} 형식으로 ${act} 때`, applies: true, expected: "파일이 열리고 내용이 화면과 같다" },
    { label: "다른 형식", value: `${format} 말고 다른 형식으로 ${act} 때 (요청 주소의 형식만 바꾼 경우 포함)`, applies: false, expected: "다른 형식은 고를 수 없고, 직접 요청해도 막힌다" },
  ] };
}

/** "채팅방을 나가면 대화가 모두 삭제되고 복구할 수 없다": 막히는 동작이 아니라 되돌릴 수 없는 결과 */
function irreversible(text: string): Situations | undefined {
  const m = text.match(/^(.{2,30}?)(?:하면|면)\s+(.*(?:삭제|사라|없어|초기화|소멸|파기|해지|취소|탈퇴)[^.]*?(?:복구|복원|되돌|되살|취소|철회)[^.]*?(?:수 없|불가|안 된|않는))/);
  if (!m || /"|\d/.test(text)) return undefined;
  const act = text.slice(0, text.indexOf(m[2])).trim().replace(/,$/, "");
  return { axis: "경계값", note: "되돌릴 수 없는 동작", points: [
    { label: "하기 전 확인", value: `${act.replace(/면$/, "")}려고 할 때`.replace(/하려고/, "하려고"), applies: true, expected: "되돌릴 수 없다는 안내와 함께 다시 묻고, 취소하면 아무것도 바뀌지 않는다" },
    { label: "하고 난 뒤", value: `"${act}"을 실제로 한 상태`, applies: true, expected: m[2].trim() + (/[없]$/.test(m[2]) ? "다" : "") },
    { label: "다른 길로 남아 있는지", value: "새로고침, 다른 기기, 검색, 알림, 이전 주소로 확인", applies: true, expected: "지워진 내용이 어디에서도 보이지 않는다" },
  ] };
}

/** "인터넷이 끊기면 보관했다가 다시 연결되면 순서대로 보낸다" */
function resend(text: string): Situations | undefined {
  const m = text.match(/(?:인터넷|네트워크|통신|연결|와이파이)[이가]?\s*(?:끊기|끊어지|없으|불안정하)[^.]*?면\s([^.]*(?:연결되|복구되|돌아오)[^.]*?면\s*,?\s*([^.]*(?:보낸|보내|전송|동기화|업로드|올린|저장|반영)[^.]*))/);
  if (!m || /"/.test(text)) return undefined;
  return { axis: "경계값", note: "끊겼다가 다시 연결", points: [
    { label: "끊긴 동안 여러 건", value: "끊긴 상태에서 3건을 처리한 뒤 다시 연결", applies: true, expected: "3건이 한 순서 그대로 한 번씩만 처리된다" },
    { label: "보내는 도중에 끊김", value: "1건을 보내는 중에 연결을 끊었다가 다시 연결", applies: true, expected: "빠지거나 두 번 처리되지 않는다" },
    { label: "끊긴 채로 껐다 켬", value: "끊긴 상태에서 1건을 처리하고 껐다 켠 뒤 다시 연결", applies: true, expected: "보관한 것이 사라지지 않고 처리된다" },
  ] };
}

/** "차단한 사람이 보낸 메시지는 보이지 않는다" */
function blocked(text: string): Situations | undefined {
  const m = text.match(/차단(?:한|된) (사람|사용자|회원|상대|상대방|친구|계정|번호|판매자)[^.]*?(메시지|글|댓글|게시물|전화|문자|알림|쪽지|사진|상품)[^.]*(?:보이지 않|볼 수 없|숨|안 보|오지 않|받지 않|가려)/);
  if (!m || /"|\d/.test(text)) return undefined;
  const [, who, what] = m;
  return { axis: "경계값", note: "차단 전, 차단 중, 해제 뒤", points: [
    { label: "차단하지 않음", value: `차단하지 않은 ${who}의 ${what}`, applies: false, expected: `${josa(what, "이", "가")} 보인다` },
    { label: "차단 중", value: `차단한 ${who}이 새로 보낸 ${what}`.replace(/([가-힣])이 새로/, (_, c) => `${josa(c, "이", "가")} 새로`), applies: true, expected: `목록, 알림, 검색 결과 어디에서도 ${josa(what, "이", "가")} 보이지 않는다` },
    { label: "여럿이 함께 있는 곳", value: `차단한 ${josa(who, "과", "와")} 함께 있는 단체방이나 공용 목록`, applies: true },
    { label: "차단 해제 뒤", value: `차단을 푼 뒤 새로 온 ${what}`, applies: false, expected: `${josa(what, "이", "가")} 다시 보인다` },
  ] };
}

/** 기준마다 하는 일이 다를 때: 앞 단계에서는 뒤 단계의 일이 일어나지 않아야 한다 */
function staged(text: string): Situations | undefined {
  const s = stagesOf(text);
  if (!s) return undefined;
  const [a, b] = s.stages;
  const at = (n: number) => `${n.toLocaleString("ko-KR")}${s.unit}`;
  const what = (act: string) => act.replace(/[을를]?\s*(?:보낸다|보냅니다|띄운다|표시한다|알린다)?$/, "");
  const [first, second] = [what(a.act), what(b.act)];
  return { axis: "경계값", note: `${at(a.from)}부터 ${first}, ${at(b.from)}부터 ${second}`, points: [
    { label: "첫 기준 직전", value: at(a.from - 1), applies: false, expected: "아무 일도 일어나지 않는다" },
    { label: "첫 기준", value: at(a.from), applies: true, expected: `"${first}"만 한 번 일어난다` },
    { label: "다음 기준 직전", value: at(b.from - 1), applies: true, expected: `"${second}"은 아직 일어나지 않고, "${first}"이 되풀이되지 않는다` },
    { label: "다음 기준", value: at(b.from), applies: true, expected: `"${second}"이 한 번 일어난다` },
    { label: "한 번에 두 기준을 넘김", value: `${at(a.from - 1)}에서 한 번에 ${at(b.from)}`, applies: true, expected: `"${second}"이 빠지지 않는다. "${first}"도 함께 일어나는지는 기록해 PM에게 확인한다` },
  ] };
}

/** "지난달 같은 날짜까지의 지출과 비교": 지난달에 그 날짜가 없을 때 */
function sameDay(text: string): Situations | undefined {
  const m = text.match(/(지난달|전월|전달|작년|전년)(?:의)?\s*(?:같은 (?:날짜?|기간|날)|동일(?:한)? (?:날짜?|기간|일자?)|동기간?)/);
  if (!m || /"|\d/.test(text)) return undefined;
  const year = /년/.test(m[1]);
  const [now, then, odd] = year ? ["2025년 3월 15일", "2024년 3월 15일", "2024년 2월 29일"] : ["4월 15일", "3월 15일", "3월 31일"];
  return { axis: "경계값", note: `${m[1]}과 날짜 맞추기`, ask: `${m[1]}에 같은 날짜가 없으면(예: ${odd})`, points: [
    { label: "보통 날짜", value: `오늘이 ${now}`, applies: true, expected: `${then}까지의 값과 비교한다` },
    { label: `${m[1]}에 없는 날짜`, value: `오늘이 ${odd}`, applies: false },
    { label: `${m[1]} 기록이 없음`, value: `${m[1]}에 기록이 하나도 없는 상태`, applies: true, expected: "0으로 나눈 값이나 빈 화면이 나오지 않고, 비교할 기록이 없다고 알 수 있다" },
  ] };
}

/** "3회 모두 실패하면 구독을 일시정지한다": 마지막에 성공한 경우와 모두 실패한 경우 */
function retries(text: string): Situations | undefined {
  const m = text.match(/(\d+)\s*(회|번)\s*(?:모두|다|전부|연속으로?)\s*실패하면\s*([^."]+)/);
  if (!m || Number(m[1]) < 2) return undefined;
  const [n, unit, act] = [Number(m[1]), m[2], m[3].trim()];
  return { axis: "경계값", note: `${n}${unit} 모두 실패`, points: [
    { label: "첫 시도에 성공", value: "처음부터 성공하는 상태", applies: false, expected: "한 번만 처리되고 다시 시도하지 않는다" },
    { label: `${n - 1}${unit} 실패한 뒤 성공`, value: `${n - 1}${unit} 실패하고 ${n}${unit}째에 성공하는 상태`, applies: false, expected: `성공한 순간 멈추고 한 번만 처리된다. 다음은 일어나지 않는다: ${act}` },
    { label: `${n}${unit} 모두 실패`, value: `${n}${unit} 모두 실패하는 상태`, applies: true, expected: `더 시도하지 않고 다음이 한 번 일어난다: ${act}. 첫 시도도 ${n}${unit}에 들어가는지 기록한다` },
    { label: "기다리는 사이 직접 해결", value: "한 번 실패한 뒤 다음 시도 전에 사용자가 직접 처리한 상태", applies: false, expected: "남은 시도가 취소되어 두 번 처리되지 않는다" },
  ] };
}

/** "첫 구독은 30% 할인하고, 두 번째 배송부터는 10% 할인한다" */
function firstThen(text: string): Situations | undefined {
  const m = text.match(/첫 ?(?:번째 )?([가-힣]{2,4}?)(?:은|는|에는|에)?\s[^.]*?(\d+(?:\.\d+)?)\s*%[^.]*?두 번째 ?(?:[가-힣]{2,4})?부터는?\s[^.]*?(\d+(?:\.\d+)?)\s*%/);
  if (!m) return undefined;
  const [, what, a, b] = m;
  const price = (rate: string) => `${a}%와 ${b}% 가운데 ${rate}%만 적용된다. 10,000원이면 ${Math.round(10000 * (1 - Number(rate) / 100)).toLocaleString("ko-KR")}원`;
  if (!/할인/.test(text)) return undefined;
  return { axis: "경계값", note: "순서마다 다른 비율", points: [
    { label: "첫 번째", value: `첫 ${what}`, applies: true, expected: price(a) },
    { label: "두 번째", value: "두 번째", applies: true, expected: price(b) },
    { label: "세 번째", value: "세 번째", applies: true, expected: price(b) },
    { label: "그만뒀다가 다시 시작", value: `해지하거나 취소한 뒤 다시 시작한 첫 ${what}`, applies: true, expected: `첫 ${what} 할인을 되풀이해 받을 수 있는지 기록해 PM에게 확인한다` },
  ] };
}

/** "배송지를 바꾸면 다음 배송부터 적용된다": 이미 진행 중인 것은 그대로여야 한다 */
function fromNext(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[을를] (?:바꾸|변경하|수정하)면 다음 ?([가-힣]{1,6}?)부터 (?:적용|반영)/);
  if (!m || /["\d]/.test(text)) return undefined;
  const [, what, unit] = m;
  return { axis: "경계값", note: `다음 ${unit}부터 적용`, points: [
    { label: `이미 진행 중인 ${unit}`, value: `이번 ${josa(unit, "이", "가")} 시작된 뒤 ${josa(what, "을", "를")} 바꾼 상태`, applies: false, expected: `이번 ${unit}에는 바꾸기 전 값이 쓰인다` },
    { label: `다음 ${unit}`, value: `${josa(what, "을", "를")} 바꾼 뒤 처음 오는 ${unit}`, applies: true, expected: "바꾼 값이 쓰인다" },
    { label: "두 번 바꿈", value: `다음 ${unit} 전에 ${josa(what, "을", "를")} 두 번 바꾼 상태`, applies: true, expected: "마지막에 바꾼 값만 쓰인다" },
  ] };
}

/** "공지를 읽지 않은 보호자에게 24시간 뒤 다시 알린다" */
function remind(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)지 않은 ([가-힣]+)에게\s*(\d+)\s*(분|시간|일)\s*(?:뒤|후)에?\s*(?:한 번 더|다시)\s*(?:알|안내|보내|보낸|발송)/);
  if (!m) return undefined;
  const [, , who, n, unit] = m;
  const t = `${n}${unit}`;
  return { axis: "경계값", note: `${t} 뒤 다시 알림`, points: [
    { label: `${t} 직전`, value: `${josa(t, "이", "가")} 되기 직전까지 하지 않은 ${who}`, applies: false, expected: "아직 다시 알리지 않는다" },
    { label: `${t} 뒤에도 그대로`, value: `${josa(t, "이", "가")} 지나도 하지 않은 ${who}`, applies: true, expected: "한 번 다시 알린다" },
    { label: "그 사이에 함", value: `첫 알림 뒤 ${t} 안에 한 ${who}`, applies: false, expected: "다시 알리지 않는다" },
    { label: "다시 알린 뒤에도 그대로", value: `다시 알린 뒤 ${josa(t, "이", "가")} 더 지나도 하지 않은 ${who}`, applies: true, expected: "몇 번까지 되풀이하는지 기록해 PM에게 확인한다" },
  ] };
}

/** 시간대마다 요금이 다를 때: 시간대 밖에서는 막히는 것이 아니라 평소 요금이다 */
function nightFee(text: string): Situations | undefined {
  const h = feeHours(text);
  if (!h) return undefined;
  return { axis: "경계값", note: `${h.from}~${h.to} 요금`, ask: `이용하는 도중에 ${h.from.replace(/^0?(\d+):00$/, "$1시")}가 되면`, points: [
    { label: `${h.from} 직전`, value: h.before, applies: false, expected: "평소 요금이 적용된다" },
    { label: "시작", value: h.from, applies: true, expected: `${josa(h.fee, "이", "가")} 적용된다` },
    { label: `${h.to} 직전`, value: h.last, applies: true, expected: `${josa(h.fee, "이", "가")} 적용된다` },
    { label: `${h.to} 직후`, value: h.after, applies: false, expected: "평소 요금으로 돌아온다" },
    { label: "이용 도중 시간대가 바뀜", value: `${h.before}에 시작해 ${h.from} 뒤에 끝난 이용`, applies: true, open: true, expected: "어느 요금이 적용되는지 기록해 PM에게 확인한다" },
  ] };
}

/** "잠금 해제 요금은 1,000원이고, 1분마다 150원씩 붙는다" */
function meter(text: string): Situations | undefined {
  const m = text.match(/(\d[\d,]*)\s*원(?:이고|이며|에|,)[,，]?\s*(?:[가-힣]+\s)?(\d+)\s*(분|시간|km|초)\s*(?:마다|당)\s*(\d[\d,]*)\s*원/);
  if (!m || /(최대|최소|이후|초과|지나|넘|무료|추가로 \d+\s*분)/.test(text)) return undefined;
  const [base, n, unit, add] = [toNumber(m[1]), Number(m[2]), m[3], toNumber(m[4])];
  const won = (k: number) => `${(base + add * k).toLocaleString("ko-KR")}원`;
  return { axis: "경계값", note: `기본 ${m[1]}원에 ${n}${unit}마다 ${m[4]}원`, points: [1, 2, 10].map((k) => ({ label: `${n * k}${unit}`, value: `${n * k}${unit} 이용`, applies: true, expected: `${won(k)}이다(기본 ${m[1]}원 + ${m[4]}원 × ${k})` })) };
}

/** "최고 속도는 시속 25km이며, 어린이 보호구역에서는 시속 15km로 줄어든다" */
function zoneSpeed(text: string): Situations | undefined {
  const m = text.match(/속도[는은]\s*(?:최대\s*)?(?:시속\s*)?(\d+)\s*(km(?:\/h)?)[^.\d]*?[고며],?\s*([가-힣 ]{2,15}?)에서는?\s*(?:최대\s*)?(?:시속\s*)?(\d+)\s*km/);
  if (!m) return undefined;
  const [, fast, , zone, slow] = m;
  return { axis: "경계값", note: `${zone} 안팎의 속도`, points: [
    { label: `${zone} 밖`, value: `${zone} 밖에서 끝까지 가속`, applies: true, expected: `시속 ${fast}km를 넘지 않는다` },
    { label: `${zone} 안`, value: `${zone} 안에서 끝까지 가속`, applies: true, expected: `시속 ${slow}km를 넘지 않는다` },
    { label: "빠르게 들어감", value: `시속 ${fast}km로 ${zone}에 들어간 순간`, applies: true, expected: `갑자기 멈추지 않고 시속 ${slow}km까지 줄어든다. 줄어드는 데 걸린 시간과 거리를 기록한다` },
    { label: "빠져나옴", value: `${zone}에서 나온 뒤 가속`, applies: true, expected: `다시 시속 ${fast}km까지 올라간다` },
  ] };
}

/** "1년 동안 30잔 이상 마시면 골드 등급이 된다": 기간과 수를 따로 볼 수 없다 */
function periodCount(text: string): Situations | undefined {
  const m = text.match(/(\d+)\s*(년|개월|주|일)\s*(?:동안|간|안에|이내에)\s+(\d[\d,]*)\s*(잔|회|번|건|개|권|편)\s*이상\s*([가-힣]+)면\s*([^."]+)/);
  if (!m || /"/.test(text) || toNumber(m[3]) < 2) return undefined;
  const [span, n, unit, act] = [`${m[1]}${m[2]}`, toNumber(m[3]), m[4], m[6].trim()];
  const count = (v: number) => `${v.toLocaleString("ko-KR")}${unit}`;
  return { axis: "경계값", note: `${span} 동안 ${count(n)} 이상`, points: [
    { label: `${count(n - 1)}`, value: `${span} 안에 ${count(n - 1)}`, applies: false, expected: `다음이 일어나지 않는다: ${act}` },
    { label: `${count(n)}`, value: `${span} 안에 ${count(n)}`, applies: true, expected: `${count(n)}째에 한 번 일어난다: ${act}` },
    { label: "기간을 벗어난 것이 섞임", value: `${span}보다 오래된 ${count(1)}과 ${span} 안의 ${count(n - 1)}`, applies: false, expected: `오래된 ${josa(count(1), "은", "는")} 세지 않아 다음이 일어나지 않는다: ${act}` },
    { label: "채운 뒤 취소", value: `${josa(count(n), "을", "를")} 채운 뒤 ${josa(count(1), "을", "를")} 취소한 상태`, applies: false, expected: "이미 일어난 것을 되돌리는지 기록해 PM에게 확인한다" },
  ] };
}

/** "스탬프 10개를 모으면 쿠폰을 준다": 모자람, 꼭 맞음, 남음, 두 번 채움 */
function collect(text: string): Situations | undefined {
  const m = text.match(/([가-힣]{2,8})[을를]?\s*(\d[\d,]*)\s*(개|장|점|잔|회|번|칸)[을를]?\s*(?:모두 |다 )?(?:모으|모이|채우|적립하)면\s*([^."]+)/);
  if (!m || /"/.test(text) || toNumber(m[2]) < 2) return undefined;
  const [what, n, unit, act] = [m[1].replace(/[을를]$/, ""), toNumber(m[2]), m[3], m[4].trim()];
  const has = (v: number) => `${what} ${v.toLocaleString("ko-KR")}${unit}`;
  return { axis: "경계값", note: `${has(n)} 모으기`, points: [
    { label: has(n - 1), value: has(n - 1), applies: false, expected: `다음이 일어나지 않는다: ${act}` },
    { label: has(n), value: has(n), applies: true, expected: `한 번 일어난다: ${act}` },
    { label: "한 번에 넘김", value: `${has(n - 1)}에서 한 번에 2${unit} 추가`, applies: true, expected: `한 번 일어나고 남은 1${josa(unit, "이", "가")} 사라지지 않는다` },
    { label: "두 번 채움", value: `한 번에 ${has(n * 2)}`, applies: true, expected: `두 번 일어난다: ${act}` },
  ] };
}

/** "매장이 문을 닫으면 앱 주문을 받지 않는다": 담아 둔 채 닫힌 경우까지 */
function closed(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+[이가] (?:문을 닫|영업을 마치|영업을 끝내|휴무이|쉬|마감하|마감되)[가-힣]*면)\s+(?:[가-힣]+ )?(주문|예약|접수|신청)[을를은]?\s*(?:받지 않|할 수 없|중단)/);
  if (!m) return undefined;
  const [, when, what] = m;
  return { axis: "경계값", note: `${what}을 받는 때와 받지 않는 때`.replace("접수을", "접수를"), points: [
    { label: "열려 있을 때", value: `"${when}"에 해당하지 않는 상태`, applies: false, expected: `${josa(what, "이", "가")} 된다` },
    { label: "닫은 뒤", value: `"${when}"에 해당하는 상태`, applies: true, expected: `${josa(what, "이", "가")} 되지 않고, 언제 다시 되는지 알 수 있다` },
    { label: `${what}하는 도중에 닫힘`, value: `열려 있을 때 화면을 열고, 닫힌 뒤 ${josa(what, "을", "를")} 마치려는 상태`, applies: true, expected: `마지막 단계에서 막히고 결제되지 않는다` },
  ] };
}

/** "욕설을 3번 하면 상담을 끝낼 수 있다" */
function nthTime(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+[을를]?)\s(\d+)\s*(번|회|장(?=을? 받))[을를]?\s*(?:이상\s*)?(하|받으|누르|보내|어기)면\s+([^."]+)/);
  if (!m || /"/.test(text) || Number(m[2]) < 2) return undefined;
  const [, what, n, unit, verb, act] = m;
  const times = (k: number) => `${what} ${k}${unit}`;
  return { axis: "경계값", note: `${times(Number(n))} ${verb}면`, points: [
    { label: times(Number(n) - 1), value: times(Number(n) - 1), applies: false, expected: `아직 다음이 되지 않는다: ${act.trim()}` },
    { label: times(Number(n)), value: times(Number(n)), applies: true, expected: `다음이 된다: ${act.trim()}` },
    { label: "나눠서 채움", value: `한 번 끝내고 새로 시작해 모두 ${n}${unit}`, applies: true, expected: "횟수를 이어서 세는지 처음부터 세는지 기록해 PM에게 확인한다" },
  ] };
}

/** "체중이 남자는 50kg, 여자는 45kg 이상이어야 한다": 같은 값도 누구인지에 따라 결과가 다르다 */
function groupLimit(text: string): Situations | undefined {
  const m = text.match(/([가-힣]{2,6})[은는]\s*(?:만\s*)?(\d+)\s*(kg|cm|세|점|회|명|개|원|시간|분)\s*(?:이상|이하)?\s*[,，이고]+\s*([가-힣]{2,6})[은는]\s*(?:만\s*)?(\d+)\s*\3\s*(이상|이하)(?:이어야|여야|만|이면)/);
  if (!m || m[2] === m[5]) return undefined;
  const [, a, x, unit, b, y, dir] = m;
  const sign = dir === "이상" ? 1 : -1;
  const at = (who: string, v: number) => `${who} ${v}${unit}`;
  const [strict, loose] = (Number(x) - Number(y)) * sign > 0 ? [a, b] : [b, a];
  const easy = sign > 0 ? Math.min(Number(x), Number(y)) : Math.max(Number(x), Number(y));
  const each = [[a, Number(x)], [b, Number(y)]] as const;
  return { axis: "경계값", note: `${a}과 ${b}의 기준`.replace(/자과/, "자와"), ask: `기준에서 벗어나면(예: ${at(a, Number(x) - sign)})`, points: [
    ...each.flatMap(([who, v]) => [
      { label: `${at(who, v - sign)} (벗어남)`, value: at(who, v - sign), applies: false },
      { label: `${at(who, v)} (경계)`, value: at(who, v), applies: true, expected: "허용된다" },
    ]),
    { label: `${loose} 기준을 ${strict}에게`, value: at(strict, easy), applies: false, expected: `${loose}에게는 되지만 ${strict}에게는 허용되지 않는다` },
  ] };
}

/** "8주 뒤부터 다시 할 수 있다", "4주가 지나지 않으면 할 수 없다": 되기 하루 전과 되는 날 */
function waitSpan(text: string): Situations | undefined {
  const m = text.match(/(\d+)\s*(분|시간|일|주|개월|년)\s*(?:(?:뒤|후)부터\s[^.]*수 있|[이가]\s*(?:지나지|되지) ?않으면\s[^.]*(?:수 없|못))/);
  if (!m || /"/.test(text)) return undefined;
  const span = `${m[1]}${m[2]}`;
  const step = /분|시간/.test(m[2]) ? "1분" : "하루";
  return { axis: "경계값", note: `${span} 기다리기`, points: [
    { label: `${span} ${step} 전`, value: `${josa(span, "이", "가")} 되기 ${step} 전`, applies: false, expected: "아직 막히고, 언제부터 되는지 알 수 있다" },
    { label: `${span} 되는 때`, value: `꼭 ${josa(span, "이", "가")} 된 때`, applies: true, expected: "허용된다" },
    { label: `${span} 지난 뒤`, value: `${josa(span, "이", "가")} 되고 ${step} 지난 때`, applies: true, expected: "허용된다" },
  ] };
}

/** "예약 시간보다 15분 늦으면 자동으로 취소된다" */
function lateBy(text: string): Situations | undefined {
  const m = text.match(/(\d+)\s*(분|시간)\s*(?:이상\s*)?늦으면\s+([^."]+)/);
  if (!m || /"/.test(text) || Number(m[1]) < 2) return undefined;
  const [n, unit, act] = [Number(m[1]), m[2], m[3].trim()];
  return { axis: "경계값", note: `${n}${unit} 늦음`, points: [
    { label: "제시간", value: "정해진 시각", applies: false, expected: `다음이 일어나지 않는다: ${act}` },
    { label: `${n - 1}${unit} 늦음`, value: `${n - 1}${unit} 늦은 때`, applies: false, expected: `아직 다음이 일어나지 않는다: ${act}` },
    { label: `${n}${unit} 늦음`, value: `${n}${unit} 늦은 때`, applies: true, expected: `한 번 일어난다: ${act}` },
    { label: "막 처리된 뒤 도착", value: `${n}${unit}이 지난 직후 도착`.replace("시간이 ", "시간이 "), applies: true, expected: "되돌릴 방법이 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "문진표는 헌혈 당일에만 작성할 수 있다" */
function onlyToday(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+) 당일에만\s[^.]*(?:수 있|가능)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  const day = `${what} 당일`;
  return { axis: "경계값", note: `${day}에만`, points: [
    { label: "전날", value: `${what} 전날 23:59`, applies: false, expected: "막히고, 언제부터 되는지 알 수 있다" },
    { label: "당일 시작", value: `${day} 00:00`, applies: true, expected: "허용된다" },
    { label: "당일 끝", value: `${day} 23:59`, applies: true, expected: "허용된다" },
    { label: "다음 날", value: `${what} 다음 날 00:00`, applies: false, expected: "막힌다" },
  ] };
}

/** "예약 하루 전 오후 6시에 확인 문자를 보낸다" */
function dayBeforeAt(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+) (하루|이틀|사흘|\d+일) 전 (?:(오전|오후|낮|밤|저녁) ?)?(\d{1,2})시에?\s[^.]*(?:보내|보낸|발송|알린|알림)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, ahead, half, hour] = m;
  const at = `${half ? `${half} ` : ""}${hour}시`;
  return { axis: "경계값", note: `${what} ${ahead} 전 ${at}`, ask: `${what} ${ahead} 전 ${at}가 지난 뒤에 잡은 ${josa(what, "은", "는")}`, points: [
    { label: "보내는 시각", value: `${what} ${ahead} 전 ${at}`, applies: true, expected: "한 번만 받는다" },
    { label: "보내기 전에 취소", value: `${at} 전에 ${josa(what, "을", "를")} 취소한 사람`, applies: false, expected: "받지 않는다" },
    { label: "날짜를 바꿈", value: `${josa(what, "을", "를")} 다른 날로 바꾼 사람`, applies: true, expected: `전 날짜로는 받지 않고, 새 날짜의 ${ahead} 전에 한 번만 받는다` },
    { label: "시각이 지난 뒤에 잡음", value: `${what} ${ahead} 전 ${at}가 지난 뒤에 잡은 ${what}`, applies: true, open: true, expected: "바로 받는지, 받지 않는지 기록해 PM에게 확인한다" },
  ] };
}

/** "매월 25일까지 내야 하고, 늦으면 하루에 0.05%씩 연체료가 붙는다": 늦으면 막는 것이 아니라 날마다 더 받는다 */
function lateFee(text: string): Situations | undefined {
  const m = text.match(/(\d{1,2})일까지\s[^.]*(?:늦으면|지나면|넘기면|밀리면)\s+(?:하루(?:에|마다|당)?|매일)\s*(\d+(?:\.\d+)?)%씩?[^.]*(연체료|연체 ?이자|가산금)/);
  if (!m || Number(m[1]) > 27) return undefined;
  const [day, rate, name] = [Number(m[1]), Number(m[2]), m[3]];
  const won = (n: number) => `${Math.round((100000 * rate * n) / 100).toLocaleString("ko-KR")}원`;
  return { axis: "경계값", note: `${day}일까지와 ${name}`, ask: `${day}일이 주말이나 공휴일이면`, points: [
    { label: "마감일에 냄", value: `낼 돈 100,000원을 ${day}일 23:59에 냄`, applies: false, expected: `${josa(name, "이", "가")} 붙지 않는다` },
    { label: "하루 늦음", value: `낼 돈 100,000원을 ${day + 1}일에 냄`, applies: true, expected: `하루치 ${name} ${josa(won(1), "이", "가")} 붙는다` },
    { label: "이틀 늦음", value: `낼 돈 100,000원을 ${day + 2}일에 냄`, applies: true, expected: `이틀치 ${name} ${josa(won(2), "이", "가")} 붙는다. ${name}에 다시 ${josa(name, "이", "가")} 붙지 않는지도 기록한다` },
    { label: "마감일이 쉬는 날", value: `${day}일이 일요일인 달에 다음 날 냄`, applies: true, open: true, expected: `${josa(name, "이", "가")} 붙는지 기록해 PM에게 확인한다` },
  ] };
}

/** "한 달 60시간까지 무료로 주차할 수 있다": 넘으면 막히는지 돈을 받는지는 적혀 있지 않다 */
function freeUpTo(text: string): Situations | undefined {
  const m = text.match(/(?:(한 달|하루|매달|매월|매일|일주일|1년)[에]?\s*(?:최대 )?)?(\d+|한|두|세|네|다섯)\s*(시간|분)까지(?:는|만)?\s*무료(?:로|이다|입니다|다)/);
  if (!m || /이후|초과|넘으면|지나면|\d\s*원|%/.test(text)) return undefined;
  const [, period, num, unit] = m;
  const n = ({ 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5 } as Record<string, number>)[num] ?? Number(num);
  const at = (v: number) => (v ? `${v}${unit}` : unit === "시간" ? "30분" : "30초");
  return { axis: "경계값", note: `${at(Number(n))}까지 무료`, ask: `무료 ${josa(at(Number(n)), "을", "를")} 넘기면(요금을 받는지, 막는지)`, points: [
    { label: "무료 안쪽", value: at(Number(n) - 1), applies: true, expected: "무료이다" },
    { label: "무료 끝", value: at(Number(n)), applies: true, expected: "무료이다" },
    { label: "무료를 넘김", value: at(Number(n) + 1), applies: false, open: true, expected: "무료가 아니다. 넘은 만큼 요금을 받는지, 막히는지 기록해 PM에게 확인한다" },
    ...(period ? [{ label: "기간이 바뀜", value: `${at(Number(n))} 다 쓰고 ${/달|월/.test(period) ? "다음 달" : /하루|매일/.test(period) ? "다음 날" : "다음 기간"}이 된 때`, applies: true, expected: `다시 ${at(Number(n))}까지 무료이다` }] : []),
  ] };
}

/** "투표는 세대당 한 표만 할 수 있다" */
function onePer(text: string): Situations | undefined {
  const m = text.match(/(세대|가구|팀|회사|사업자|학급|반|계정|사람|회원|인|명)당\s*한\s*(표|번|개|장|명|건|곳|대)만/);
  if (!m || /"/.test(text)) return undefined;
  const [, who, unit] = m;
  const group = /세대|가구|팀|회사|사업자|학급|반/.test(who);
  const name = /^(인|명)$/.test(who) ? "사람" : who;
  return { axis: "경계값", note: `${name}당 한 ${unit}`, points: [
    { label: "처음", value: `아직 하지 않은 ${name}`, applies: true, expected: "허용된다" },
    { label: "두 번째", value: `이미 한 ${josa(name, "이", "가")} 다시 시도`, applies: false, expected: `막히고 한 ${unit}만 남는다` },
    { label: group ? "같은 곳의 다른 사람" : "다른 기기", value: group ? `같은 ${name}의 다른 사람이 시도` : `같은 ${josa(name, "이", "가")} 다른 기기에서 시도`, applies: false, expected: `막히고 한 ${unit}만 남는다` },
    { label: "동시에 두 번", value: `같은 ${name}에서 두 기기로 동시에 시도`, applies: true, expected: `하나만 처리되고 한 ${unit}만 남는다` },
  ] };
}

/** "같은 디자이너의 같은 시간에는 한 명만 예약할 수 있다" */
function oneSlot(text: string): Situations | undefined {
  const m = text.match(/같은 ([가-힣]{1,8}?)[의,]?\s*같은 (시간|시간대|날|날짜)에는?\s*한\s*(명|팀|건|사람)만\s*([가-힣]{2,4}?)(?:할|받을|잡을)?\s?수 있/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, when, unit, act] = m;
  return { axis: "경계값", note: `같은 ${what}, 같은 ${when}에 한 ${unit}`, points: [
    { label: "빈 자리", value: `아무도 ${act}하지 않은 ${when}`, applies: true, expected: "허용된다" },
    { label: "이미 찬 자리", value: `다른 사람이 먼저 ${act}한 ${josa(what, "과", "와")} ${when}`, applies: false, expected: "고를 수 없거나 막힌다" },
    { label: "동시에 시도", value: `두 사람이 같은 자리를 동시에 ${act}`, applies: true, expected: `한 ${unit}만 되고, 다른 사람은 실패를 바로 안다` },
    { label: `다른 ${what}`, value: `같은 ${when}의 다른 ${what}`, applies: true, expected: "허용된다" },
    { label: "취소된 자리", value: `먼저 ${act}한 사람이 취소한 ${when}`, applies: true, expected: "다시 허용된다" },
  ] };
}

/** "첫 방문 고객은 20% 할인받는다": 취소하거나 다시 가입한 사람도 첫 번째인지는 적혀 있지 않다 */
function firstOnly(text: string): Situations | undefined {
  const m = text.match(/첫 ?(방문|구매|주문|결제|예약|이용|가입)\s*(?:고객|회원|손님|사용자|시|할인)?[은는이에]?\s+([^."]*(?:할인|무료|적립|쿠폰|증정|혜택)[^."]*)/);
  if (!m || /"|최대|이내|이상/.test(text)) return undefined;
  const [, act, gift] = m;
  return { axis: "경계값", note: `첫 ${act}만`, ask: `첫 ${josa(act, "을", "를")} 취소한 뒤 다시 하면`, points: [
    { label: `첫 ${act}`, value: `한 번도 ${act}한 적 없는 사람`, applies: true, expected: `다음이 된다: ${gift.trim()}` },
    { label: `두 번째 ${act}`, value: `한 번 ${act}한 사람`, applies: false, expected: "혜택 없이 원래 값으로 처리된다" },
    { label: "취소한 뒤 다시", value: `첫 ${josa(act, "을", "를")} 취소한 사람`, applies: true, open: true, expected: "다시 혜택을 받는지 기록해 PM에게 확인한다" },
    { label: "탈퇴한 뒤 다시 가입", value: `혜택을 받고 탈퇴했다가 다시 가입한 사람`, applies: false, open: true, expected: "다시 혜택을 받는지 기록해 PM에게 확인한다" },
  ] };
}

/** "결석하면 이틀 전까지 알려야 돌려받는다": 숫자가 아니라 말로 적은 날짜 */
function dayWord(text: string): Situations | undefined {
  const m = text.match(/(하루|이틀|사흘|나흘) 전까지(?:는|만)?\s+([^."]+)/);
  if (!m) return undefined;
  const words = ["당일", "하루 전", "이틀 전", "사흘 전", "나흘 전", "닷새 전"];
  const n = words.indexOf(`${m[1]} 전`);
  const last = `${m[1]} 전`;
  return { axis: "경계값", note: `${last}까지`, ask: `${josa(words[n - 1], "이", "가")} 되어 기한이 지나면`, points: [
    { label: "하루 여유", value: words[n + 1], applies: true, expected: `다음이 된다: ${m[2].trim()}` },
    { label: "마지막 날", value: `${last} 23:59`, applies: true, expected: `다음이 된다: ${m[2].trim()}` },
    { label: "기한이 지남", value: n === 1 ? "당일 00:00" : `${words[n - 1]} 00:00`, applies: false, expected: "기한이 지나 되지 않고, 왜 안 되는지 알 수 있다" },
  ] };
}

/** "셋째 자녀부터는 무료다" */
function fromNth(text: string): Situations | undefined {
  const m = text.match(/(둘째|셋째|넷째|두 번째|세 번째|네 번째)(?: ([가-힣]{1,8}?))?부터(?:는)?\s+([^."]+)/);
  if (!m) return undefined;
  const order = / 번째/.test(m[1]) ? ["첫 번째", "두 번째", "세 번째", "네 번째", "다섯 번째"] : ["첫째", "둘째", "셋째", "넷째", "다섯째"];
  const n = order.indexOf(m[1]);
  const at = (i: number) => `${order[i]}${m[2] ? ` ${m[2]}` : ""}`;
  return { axis: "경계값", note: `${at(n)}부터`, points: [
    { label: "바로 앞", value: at(n - 1), applies: false, expected: `아직 다음이 적용되지 않는다: ${m[3].trim()}` },
    { label: "시작", value: at(n), applies: true, expected: `다음이 적용된다: ${m[3].trim()}` },
    { label: "그다음", value: at(n + 1), applies: true, expected: `다음이 적용된다: ${m[3].trim()}` },
  ] };
}

/** "매주 금요일 오후 5시에 올라온다" */
function weeklyAt(text: string): Situations | undefined {
  const m = text.match(/매주 ([월화수목금토일])요일 (?:(오전|오후|밤|저녁|아침|낮) ?)?(\d{1,2})시(?: ?(\d{1,2})분)?에\s+([^."]+)/);
  if (!m) return undefined;
  const hour = Number(m[3]) + (/오후|밤|저녁/.test(m[2] ?? "") && Number(m[3]) < 12 ? 12 : 0);
  const mins = hour * 60 + Number(m[4] ?? 0);
  if (mins < 1 || mins >= 1440) return undefined;
  const clock = (t: number) => `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
  const week = "월화수목금토일";
  const day = `${m[1]}요일`;
  const act = m[5].trim();
  return { axis: "경계값", note: `매주 ${day} ${clock(mins)}`, ask: `${josa(day, "이", "가")} 공휴일이면`, points: [
    { label: "1분 전", value: `${day} ${clock(mins - 1)}`, applies: false, expected: `아직 다음이 일어나지 않는다: ${act}` },
    { label: "정각", value: `${day} ${clock(mins)}`, applies: true, expected: `한 번 일어난다: ${act}` },
    { label: "전날 같은 시각", value: `${week[(week.indexOf(m[1]) + 6) % 7]}요일 ${clock(mins)}`, applies: false, expected: `다음이 일어나지 않는다: ${act}` },
    { label: "공휴일", value: `${josa(day, "이", "가")} 공휴일인 주`, applies: true, open: true, expected: "그대로 일어나는지, 앞뒤로 옮기는지 기록해 PM에게 확인한다" },
  ] };
}

/** "소수점 첫째 자리까지 적는다": 더 길게 적었을 때 막는지 줄이는지는 적혀 있지 않다 */
function decimals(text: string): Situations | undefined {
  const m = text.match(/소수점? ?(첫째|둘째|셋째|한|두|세) ?자리까지(?:만)?\s*(?:적|입력|쓸|넣|받)/);
  if (!m || /반올림|버림|버린|올림/.test(text)) return undefined;
  const n = /첫째|한/.test(m[1]) ? 1 : /둘째|두/.test(m[1]) ? 2 : 3;
  const num = (d: number) => `12${d ? "." : ""}${"3456".slice(0, d)}`;
  return { axis: "경계값", note: `소수점 ${n}자리까지`, ask: `${num(n + 1)}처럼 소수점 ${n + 1}자리를 적으면(막는지, 줄이는지)`, points: [
    { label: "정수", value: num(0), applies: true, expected: "저장된다" },
    { label: `소수점 ${n}자리`, value: num(n), applies: true, expected: `${num(n)} 그대로 저장된다` },
    { label: `소수점 ${n + 1}자리`, value: num(n + 1), applies: false, open: true, expected: "막는지, 반올림하거나 버려서 줄이는지 기록해 PM에게 확인한다" },
  ] };
}

/** "동반 1인까지 30% 할인받는다": 넘은 사람은 막히는 것이 아니라 제값을 낸다 */
function discountUpTo(text: string): Situations | undefined {
  const m = text.match(/(\d+)\s*(인|명|개|장|잔|권|벌)까지(?:는|만)?\s*(\d+(?:\.\d+)?)%\s*(?:를 |을 )?할인/);
  if (!m || /이후|초과|넘으면|최소|이상/.test(text)) return undefined;
  const [n, unit, rate] = [Number(m[1]), m[2], m[3]];
  return { axis: "경계값", note: `${n}${unit}까지 ${rate}% 할인`, points: [
    { label: "할인 끝", value: `${n}${unit}`, applies: true, expected: `${n === 1 ? "" : "모두 "}${rate}% 할인된다` },
    { label: "하나 더", value: `${n + 1}${unit}`, applies: false, expected: `막히지 않는다. ${n}${unit}만 ${rate}% 할인되고 나머지 1${unit}은 제값이다` },
  ] };
}

/** "대기 시간은 5분마다 새로 고친다" */
function everyFew(text: string): Situations | undefined {
  const m = text.match(/([가-힣][가-힣 ]{0,14}?)[은는이가]\s+(\d+)\s*(초|분)마다\s*(?:자동으로 )?(?:새로 ?고친|새로 ?고침|업데이트|다시 계산)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, n, unit] = m;
  const gap = `${n}${unit}`;
  return { axis: "경계값", note: `${gap}마다 새로 고침`, points: [
    { label: "화면을 켜 둠", value: `화면을 켜 둔 채 값이 바뀌고 ${gap} 지남`, applies: true, expected: `아무것도 누르지 않아도 ${josa(what.trim(), "이", "가")} 바뀐 값으로 보인다` },
    { label: "다른 앱에 다녀옴", value: `${gap} 넘게 다른 앱을 쓰다 돌아옴`, applies: true, expected: "옛 값에 머물지 않고 바로 새 값을 보여 준다" },
    { label: "인터넷이 끊김", value: "인터넷이 끊긴 채 새로 고칠 때가 됨", applies: true, expected: "마지막 값과 그 시각을 알 수 있고, 다시 이어지면 새 값으로 바뀐다" },
  ] };
}

/** "이기면 3점, 비기면 1점, 지면 0점을 준다": 경우마다 다른 결과 */
function eachCase(text: string): Situations | undefined {
  if (/"/.test(text)) return undefined;
  const parts = text.replace(/\.\s*$/, "").split(/,\s*/);
  if (parts.length < 3) return undefined;
  const cases = parts.map((x) => x.match(/^([가-힣 ]{1,12}면)\s+(\d[\d,.]*\s*[가-힣%A-Za-z]{1,4}?)(?:[을를이가]?\s+[^,]*)?$/));
  if (cases.some((c) => !c)) return undefined;
  return { axis: "경계값", note: "경우마다 다른 값", points: cases.map((c) => ({ label: c![1], value: `"${c![1]}"에 해당하는 상태`, applies: true, expected: `결과가 ${c![2].replace(/[을를]$/, "")}이다. 다른 경우의 값이 섞이지 않는다` })) };
}

/** "승점이 같으면 골득실, 다득점 순으로 순위를 정한다": 마지막 기준까지 같을 때는 적혀 있지 않다 */
function tieBreak(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[이가] 같으면\s+([가-힣 ]{2,10}(?:,\s*[가-힣 ]{2,10})+)\s*순(?:으로|서로|서대로)/);
  if (!m || /"/.test(text)) return undefined;
  const keys = [m[1], ...m[2].split(",").map((x) => x.trim())];
  return { axis: "경계값", note: "같을 때의 순서", ask: `${keys.join(", ")}까지 모두 같으면`, points: [
    ...keys.map((k, i) => ({ label: i ? `${josa(k, "으로", "로")} 가름` : `${josa(k, "이", "가")} 다름`, value: i ? `${josa(keys.slice(0, i).join(", "), "은", "는")} 같고 ${josa(k, "은", "는")} 다른 둘` : `${josa(k, "은", "는")} 다르고 나머지는 거꾸로인 둘`, applies: true, expected: `${josa(k, "이", "가")} 앞선 쪽이 먼저 나온다` })),
    { label: "모두 같음", value: `${josa(keys.join(", "), "이", "가")} 모두 같은 둘`, applies: true, open: true, expected: "볼 때마다 순서가 바뀌지 않는지, 같은 순위로 치는지 기록해 PM에게 확인한다" },
  ] };
}

/** "경기 시작 10분 전까지 7명이 모이지 않으면 몰수패로 처리한다": 시각과 인원을 함께 본다 */
function gatherBy(text: string): Situations | undefined {
  const m = text.match(/([가-힣 ]{0,14}?)\s*(\d+)\s*(분|시간|일) 전까지\s*(\d+)\s*(명|팀|건|개)[이가]?\s*(모이|차|채워지|신청하|참가하|들어오)지 않으면\s+([^."]+)/);
  if (!m || Number(m[4]) < 2) return undefined;
  const [, base, n, unit, need, count, , act] = m;
  const at = `${base.trim()} ${n}${unit} 전`.trim();
  return { axis: "경계값", note: `${at} ${need}${count}`, points: [
    { label: "하나 모자람", value: `${at}에 ${Number(need) - 1}${count}`, applies: true, expected: `다음이 일어난다: ${act.trim()}` },
    { label: "꼭 채움", value: `${at}에 ${need}${count}`, applies: false, expected: `다음이 일어나지 않는다: ${act.trim()}` },
    { label: "아직 기한 전", value: `${at}이 되기 직전에 ${Number(need) - 1}${count}`, applies: false, expected: `아직 다음이 일어나지 않는다: ${act.trim()}` },
    { label: "기한 뒤에 채움", value: `${at}이 지난 뒤 ${need}번째가 도착`, applies: true, expected: "이미 처리된 결과를 되돌릴 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "양 팀 주장이 모두 확인해야 확정된다" */
function allAgree(text: string): Situations | undefined {
  const m = text.match(/(?:^|[고며,]\s*)([가-힣 ]{2,14}?)[이가]? 모두 (확인|동의|승인|서명|수락)해야\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const [, who, act, done] = m;
  return { axis: "경계값", note: `모두 ${act}`, ask: `${who.trim()} 가운데 한쪽이 거절하거나 답하지 않으면`, points: [
    { label: `한쪽만 ${act}`, value: `${who.trim()} 가운데 한쪽만 ${act}`, applies: false, expected: `아직 다음이 되지 않고, 누가 남았는지 알 수 있다: ${done.trim()}` },
    { label: `모두 ${act}`, value: `${josa(who.trim(), "이", "가")} 모두 ${act}`, applies: true, expected: `한 번만 다음이 된다: ${done.trim()}` },
    { label: "한쪽이 거절", value: `한쪽은 ${act}, 다른 쪽은 거절`, applies: false, open: true, expected: "어떻게 되는지 기록해 PM에게 확인한다" },
    { label: `${act}한 뒤 내용이 바뀜`, value: `한쪽이 ${act}한 뒤 내용이 바뀐 상태`, applies: false, expected: `바뀐 내용으로 다시 ${act}받는다` },
  ] };
}

/** "하위 2팀은 다음 시즌에 강등된다" */
function rankCut(text: string): Situations | undefined {
  const m = text.match(/(상위|하위)\s*(\d+)\s*(팀|명|개|곳|건)[은는이가만]*\s+([^."]+)/);
  if (!m || /"|%/.test(text)) return undefined;
  const [, side, n, unit, act] = m;
  const from = side === "상위" ? "위에서" : "아래에서";
  return { axis: "경계값", note: `${side} ${n}${unit}`, ask: `${from} ${n}번째와 ${Number(n) + 1}번째의 순위가 같으면`, points: [
    { label: "경계 안", value: `${from} ${n}번째 ${unit === "명" ? "사람" : unit}`, applies: true, expected: `다음이 된다: ${act.trim()}` },
    { label: "경계 밖", value: `${from} ${Number(n) + 1}번째 ${unit === "명" ? "사람" : unit}`, applies: false, expected: `다음이 되지 않는다: ${act.trim()}` },
    { label: "경계에서 동점", value: `${from} ${n}번째와 ${Number(n) + 1}번째의 성적이 같음`, applies: true, open: true, expected: "누가 들어가는지 기록해 PM에게 확인한다" },
  ] };
}

/** "스토리는 24시간 뒤에 사라진다" */
function vanishAfter(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[은는이가]\s+(?:올린 지 |등록 |게시 |작성 )?(\d+)\s*(분|시간|일|주)\s*(?:뒤|후)에?\s*(?:자동으로 )?(사라|삭제|지워|만료)[가-힣]*\.?$/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, n, unit] = m;
  const [span, small] = [`${n}${unit}`, /분|시간/.test(unit) ? "1분" : "하루"];
  return { axis: "경계값", note: `${span} 뒤에 사라짐`, points: [
    { label: "사라지기 직전", value: `${josa(span, "이", "가")} 되기 ${small} 전`, applies: false, expected: `${josa(what, "이", "가")} 아직 보인다` },
    { label: "사라질 때", value: `꼭 ${josa(span, "이", "가")} 된 때`, applies: true, expected: `목록과 상세 화면 어디에도 ${josa(what, "이", "가")} 보이지 않는다` },
    { label: "보고 있던 화면", value: `${josa(what, "을", "를")} 열어 둔 채 ${josa(span, "이", "가")} 지남`, applies: true, expected: "오류 화면 없이 사라졌다고 알 수 있다" },
    { label: "주소로 열기", value: `사라진 ${what}의 공유 주소로 접속`, applies: true, expected: "내용이 보이지 않는다" },
  ] };
}

/** "신고가 5건 쌓이면 글을 자동으로 숨긴다": 여러 사람이 하는 것만. "노쇼가 3번 쌓이면"은 한 사람의 횟수다 */
function pileUp(text: string): Situations | undefined {
  const m = text.match(/(신고|추천|비추천|반대|요청|투표|동의|좋아요)[이가]\s*(\d+)\s*(건|번|회|개|명)(?:\s*이상)?\s*(?:이 |가 )?(쌓이|누적되|모이)면\s+([^."]+)/);
  if (!m || Number(m[2]) < 2) return undefined;
  const [, what, num, unit, , act] = m;
  const n = Number(num);
  return { axis: "경계값", note: `${what} ${n}${unit}`, ask: `한 사람이 여러 번 해서 ${josa(what, "이", "가")} ${n}${unit} 쌓이면`, points: [
    { label: "하나 모자람", value: `서로 다른 사람의 ${what} ${n - 1}${unit}`, applies: false, expected: `아직 다음이 일어나지 않는다: ${act.trim()}` },
    { label: "꼭 채움", value: `서로 다른 사람의 ${what} ${n}${unit}`, applies: true, expected: `다음이 일어난다: ${act.trim()}` },
    { label: "한 사람이 여러 번", value: `한 사람의 ${what} ${n}${unit}`, applies: false, open: true, expected: "한 번으로 세는지, 모두 세는지 기록해 PM에게 확인한다" },
  ] };
}

/** "탈퇴하면 30일 동안 보관한 뒤 모두 지운다" */
function keepThenDelete(text: string): Situations | undefined {
  const m = text.match(/^(?:([가-힣 ]{2,12}?)(?:하|되)면\s+)?[^."]*?(\d+)\s*(일|개월|년|주)\s*(?:동안|간)\s*(?:보관|보존|저장)(?:한|하고|했다가)\s*(?:뒤에?|후에?|나서)?\s*[^."]*?(?:지운|지워|삭제|파기|폐기)/);
  if (!m) return undefined;
  const [, act, n, unit] = m;
  // 퇴소·졸업처럼 본인이 지운 것이 아니면 보관하는 동안 볼 수 있는지 알 수 없다
  if (!/(탈퇴|삭제|해지|지우)/.test(act ?? "")) return undefined;
  const span = `${n}${unit}`;
  return { axis: "경계값", note: `${span} 보관 뒤 삭제`, ask: `${act ? `${act.trim()}한 뒤 ` : ""}보관하는 ${span} 안에 되돌리려고 하면`, points: [
    { label: "보관 끝나기 전", value: `${josa(span, "이", "가")} 되기 하루 전`, applies: false, expected: "다른 사람에게는 보이지 않지만 데이터는 남아 있다" },
    { label: "보관이 끝남", value: `${josa(span, "이", "가")} 지난 다음 날`, applies: true, expected: "모두 지워져 관리자 화면이나 주소로도 볼 수 없다" },
    { label: "보관 중에 되돌리기", value: `${span} 안에 다시 로그인하거나 되돌리기를 시도`, applies: false, open: true, expected: "되돌릴 수 있는지, 새로 시작하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "차단하면 서로의 글과 댓글이 보이지 않는다" */
function blockBoth(text: string): Situations | undefined {
  const m = text.match(/^차단하면\s+서로의?\s+([가-힣, ]+?)[이가은는을를]\s+(?:[가-힣]+ )?(?:보이지|볼 수 없|안 보)/);
  if (!m) return undefined;
  const what = m[1].trim();
  return { axis: "경계값", note: "서로 차단", points: [
    { label: "차단한 사람", value: `차단한 계정으로 상대의 ${what} 찾기`, applies: true, expected: "보이지 않는다" },
    { label: "차단당한 사람", value: `차단당한 계정으로 상대의 ${what} 찾기`, applies: true, expected: "보이지 않고, 차단당했다는 알림도 가지 않는다" },
    { label: "다른 사람의 글에서", value: "두 사람이 함께 댓글을 단 다른 사람의 글", applies: true, expected: "서로의 댓글만 보이지 않는다" },
    { label: "차단 해제", value: "차단을 푼 뒤", applies: false, expected: `${josa(what, "이", "가")} 다시 보인다` },
  ] };
}

/** "좋아요를 한 번 더 누르면 취소된다" */
function toggled(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[을를]\s*(?:한 번 더|다시(?: 한 번)?)\s*(?:누르|탭하|클릭하)면\s+(?:[가-힣]+[이가] )?(취소|해제|꺼)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${what} 켜고 끄기`, points: [
    { label: "한 번", value: `${what} 한 번 누름`, applies: false, expected: `${josa(what, "이", "가")} 켜지고 개수가 1 늘어난다` },
    { label: "두 번", value: `${what} 두 번 누름`, applies: true, expected: "꺼지고 개수가 처음으로 돌아간다. 새로 고쳐도 같다" },
    { label: "빠르게 여러 번", value: `${what} 1초 안에 다섯 번 누름`, applies: true, expected: "켜진 채로 끝나고 개수가 1만 늘어난다. 새로 고쳐도 같다" },
  ] };
}

/** "아이디는 영문 소문자와 숫자, 밑줄만 쓸 수 있다" */
function onlyLetters(text: string): Situations | undefined {
  const m = text.match(/([가-힣 ]{1,12}?)[은는에]{1,2}\s+((?:영문|영어|한글|숫자|소문자|대문자)[가-힣,·() _.-]*?)만\s*(?:쓸|입력|사용|넣을)/);
  if (!m || /"/.test(text)) return undefined;
  const [, name, list] = m;
  const lower = /소문자/.test(list);
  const upper = /대문자/.test(list);
  const latin = /영문|영어/.test(list);
  const kinds: [string, string, boolean][] = [
    ["영문 소문자", "abc", lower || (latin && !upper)],
    ["영문 대문자", "ABC", upper || (latin && !lower)],
    ["숫자", "123", /숫자/.test(list)],
    ["한글", "가나다", /한글/.test(list)],
    ["밑줄", "_", /밑줄|_/.test(list)],
    ["공백", "a b", /공백|띄어쓰기/.test(list)],
    ["그림 문자", "😀", /이모지|그림/.test(list)],
  ];
  const ok = kinds.filter((k) => k[2]);
  const mix = ok.map((k) => k[1]).join("");
  return { axis: "경계값", note: `${name.trim()}에 쓸 수 있는 글자`, ask: `${name.trim()}에 쓸 수 없는 글자를 넣으면(예: ${kinds.find((k) => !k[2])?.[0]})`, points: [
    { label: "허용된 글자를 모두 섞음", value: mix, applies: true, expected: "저장된다" },
    ...kinds.filter((k) => !k[2]).map(([kind, sample]) => ({ label: `${kind} 섞음`, value: `${ok[0]?.[1] ?? ""}${sample}`, applies: false, expected: `저장되지 않고, ${josa(kind, "은", "는")} 쓸 수 없다는 것을 알 수 있다` })),
  ] };
}

/** "한 시간에 6곡까지 건너뛸 수 있다": 다 쓴 뒤 언제 다시 되는지가 빠지기 쉽다 */
function perHour(text: string): Situations | undefined {
  const m = text.match(/(?:한|1) ?(시간|분)에\s+(?:최대 )?(\d+)\s*(곡|번|회|건|개|명)까지(?:만)?\s+([^."]+?) 수 있/);
  if (!m || /"/.test(text)) return undefined;
  const [, span, num, unit, act] = m;
  const n = Number(num);
  return { axis: "경계값", note: `한 ${span}에 ${n}${unit}`, ask: `${n}${josa(unit, "을", "를")} 다 쓰고 한 ${span}이 지나기 전에 시계가 다음 ${span === "시간" ? "정각" : "분"}이 되면`, points: [
    { label: `${n}${unit}째`, value: `한 ${span} 안에 ${n}${unit}째`, applies: true, expected: "된다" },
    { label: `${n + 1}${unit}째`, value: `한 ${span} 안에 ${n + 1}${unit}째`, applies: false, expected: "막히고, 언제 다시 되는지 알 수 있다" },
    { label: `한 ${span} 뒤`, value: `${n}${josa(unit, "을", "를")} 다 쓰고 처음 쓴 때부터 한 ${span}이 지남`, applies: true, expected: "다시 된다" },
    { label: "앱을 껐다 켬", value: `${n}${josa(unit, "을", "를")} 다 쓰고 앱을 껐다 켬`, applies: false, expected: "센 수가 처음으로 돌아가지 않고 그대로 막힌다" },
  ] };
}

/** "3곡마다 광고를 한 번 듣는다" */
function everyNth(text: string): Situations | undefined {
  const m = text.match(/(\d+)\s*(곡|편|판|문제|게임|화)마다\s+([^."]+)/);
  if (!m || /"/.test(text) || Number(m[1]) < 2) return undefined;
  const [, num, unit, act] = m;
  const n = Number(num);
  return { axis: "경계값", note: `${n}${unit}마다`, points: [
    { label: "하나 모자람", value: `${n - 1}${josa(unit, "을", "를")} 끝낸 뒤`, applies: false, expected: `아직 다음이 일어나지 않는다: ${act.trim()}` },
    { label: "꼭 채움", value: `${n}${josa(unit, "을", "를")} 끝낸 뒤`, applies: true, expected: `다음이 일어난다: ${act.trim()}` },
    { label: "두 번째 차례", value: `${n * 2}${josa(unit, "을", "를")} 끝낸 뒤`, applies: true, expected: `두 번째로 일어난다: ${act.trim()}` },
    { label: "앱을 껐다 켬", value: `${n - 1}${josa(unit, "을", "를")} 끝내고 앱을 껐다 켠 뒤 1${unit} 더`, applies: true, open: true, expected: "세던 수가 이어지는지 기록해 PM에게 확인한다" },
  ] };
}

/** "동시에 한 기기에서만 재생할 수 있다" */
function oneDevice(text: string): Situations | undefined {
  const m = text.match(/동시에\s*(?:한|1)\s*(?:개의 )?(기기|곳|대)에서만\s*([가-힣]+?)할 수 있/);
  if (!m || /"/.test(text)) return undefined;
  const act = m[2];
  return { axis: "경계값", note: "동시에 한 기기", ask: `한 기기에서 ${act}하는 중에 다른 기기에서 ${josa(act, "을", "를")} 시작하면`, points: [
    { label: "한 기기", value: `한 기기에서만 ${act}`, applies: true, expected: "된다" },
    { label: "두 번째 기기", value: `${act} 중에 다른 기기에서 시작`, applies: false, expected: `두 기기에서 함께 ${act}되지 않고, 멈춘 쪽에서 까닭을 알 수 있다` },
    { label: "첫 기기를 멈춘 뒤", value: `첫 기기를 멈추고 다른 기기에서 ${act}`, applies: true, expected: "된다" },
    { label: "첫 기기가 꺼짐", value: "첫 기기의 인터넷이 끊기거나 전원이 꺼진 뒤 다른 기기에서 시작", applies: true, expected: "꺼진 기기 때문에 계속 막혀 있지 않다" },
  ] };
}

/** "30일마다 한 번 인터넷에 연결해야 계속 들을 수 있다" */
function checkIn(text: string): Situations | undefined {
  const m = text.match(/(\d+)\s*(일|시간|주)마다\s*(?:한 번|1회)(?:씩|은)?\s+([^."]*?)([가-힣]+)해야\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const [, n, unit, head, verb, rest] = m;
  const span = `${n}${unit}`;
  const did = `${head}${verb}`.trim();
  const small = unit === "시간" ? "1분" : "하루";
  return { axis: "경계값", note: `${span}마다 한 번`, points: [
    { label: "기한 안", value: `마지막으로 ${did}한 지 ${josa(span, "이", "가")} 되기 ${small} 전`, applies: true, expected: `다음이 된다: ${rest.trim()}` },
    { label: "기한이 지남", value: `마지막으로 ${did}한 지 ${josa(span, "을", "를")} ${small} 넘김`, applies: false, expected: `막히고, ${did}해야 한다는 것을 알 수 있다` },
    { label: "다시 함", value: `막힌 뒤 다시 ${did}`, applies: true, expected: `처음부터 다시 준비하지 않아도 된다: ${rest.trim()}` },
    { label: "기기 시계를 돌림", value: `기한이 지난 뒤 기기 날짜를 앞당겨 되돌림`, applies: false, expected: "여전히 막힌다" },
  ] };
}

/** "전화가 오면 재생을 멈추고 통화가 끝나면 이어서 재생한다" */
function phoneCall(text: string): Situations | undefined {
  const m = text.match(/전화가 오면\s+(?:하던 )?([가-힣]+)[을를이가]\s*(?:잠시 |일시 ?)?(?:멈|정지|중지)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  const back = /(이어서|다시|계속)/.test(text);
  return { axis: "경계값", note: "전화가 올 때", ...(!back && { ask: `통화가 끝난 뒤 멈췄던 ${josa(what, "은", "는")}` }), points: [
    { label: "전화를 받음", value: `${what} 중에 온 전화를 받고 끊음`, applies: true, expected: back ? `통화 중에는 멈추고, 끝나면 멈춘 자리부터 이어진다` : "통화 중에는 멈춘다" },
    { label: "전화를 받지 않음", value: `${what} 중에 온 전화를 거절하거나 받지 않음`, applies: true, expected: back ? "벨이 그치면 멈춘 자리부터 이어진다" : "벨이 울리는 동안 멈춘다" },
    { label: "멈춰 둔 채 전화", value: `${josa(what, "을", "를")} 직접 멈춰 둔 채 전화를 받고 끊음`, applies: false, expected: "저절로 시작되지 않고 멈춘 채로 있다" },
  ] };
}

/** "이어폰을 빼면 재생을 멈춘다" */
function earphones(text: string): Situations | undefined {
  const m = text.match(/(이어폰|헤드폰|헤드셋)(?:을|이) (?:빼|뽑으|분리하|분리되|빠지)면\s+([가-힣]+)[을를이가]\s*(?:잠시 |일시 ?)?(?:멈|정지|중지)/);
  if (!m || /"/.test(text)) return undefined;
  const [, gear, what] = m;
  return { axis: "경계값", note: `${gear} 분리`, ask: `${josa(gear, "을", "를")} 다시 연결하면 멈췄던 ${josa(what, "은", "는")}`, points: [
    { label: "선을 뽑음", value: `${what} 중에 유선 ${josa(gear, "을", "를")} 뽑음`, applies: true, expected: "바로 멈추고 스피커로 소리가 나오지 않는다" },
    { label: "블루투스가 끊김", value: `${what} 중에 블루투스 ${josa(gear, "이", "가")} 꺼지거나 멀어짐`, applies: true, expected: "바로 멈추고 스피커로 소리가 나오지 않는다" },
    { label: "다시 연결", value: `멈춘 뒤 ${josa(gear, "을", "를")} 다시 연결`, applies: false, open: true, expected: "저절로 이어지는지, 멈춘 채로 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "같은 곡을 중복해서 담을 수 없다" */
function noRepeat(text: string): Situations | undefined {
  const m = text.match(/같은 ([가-힣]{1,6})[을를]\s*(?:중복해서|중복으로|두 번|여러 번|또|다시)\s*([가-힣]+) 수 없/);
  if (!m || /"/.test(text) || !/^(?:담|넣|추가할|등록할|올릴)/.test(m[2])) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `같은 ${what} 중복`, ask: `여러 ${josa(what, "을", "를")} 한꺼번에 담는데 이미 담긴 것이 섞여 있으면`, points: [
    { label: "처음 담음", value: `아직 담지 않은 ${what}`, applies: true, expected: "담긴다" },
    { label: "이미 담긴 것", value: `이미 담긴 ${what}`, applies: false, expected: "하나만 남고, 이미 담겨 있다는 것을 알 수 있다" },
    { label: "이름만 같은 것", value: `이름은 같지만 다른 ${what}`, applies: true, expected: "다른 것으로 보고 담긴다" },
    { label: "뺀 뒤 다시", value: `담았다가 뺀 ${what}`, applies: true, expected: "다시 담긴다" },
  ] };
}

/** "방명록은 작성할 때 정한 비밀번호로만 지울 수 있다" */
function ownPassword(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[은는]\s+(?:글을 )?(?:작성|등록|쓸|올릴|만들)(?:할)? 때 (?:정한|입력한|설정한|넣은)\s*비밀번호(?:로만|를 입력해야|가 맞아야)\s*([가-힣]+)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  const act = /지|삭제/.test(m[2]) ? "지우기" : /고|수정/.test(m[2]) ? "고치기" : "열기";
  return { axis: "경계값", note: `${what} 비밀번호`, ask: `정한 비밀번호를 잊어버려 ${josa(what, "을", "를")} ${act.replace("기", "")}지 못하면`, points: [
    { label: "맞는 비밀번호", value: `작성할 때 정한 비밀번호로 ${act}`, applies: true, expected: "된다" },
    { label: "틀린 비밀번호", value: `틀린 비밀번호로 ${act}`, applies: false, expected: "되지 않고 비밀번호가 다르다는 것을 알 수 있다. 내용은 그대로 남는다" },
    { label: "다른 글의 비밀번호", value: `다른 ${what}에 정한 비밀번호로 ${act}`, applies: false, expected: "되지 않는다" },
    { label: "빈 값", value: `비밀번호를 비운 채 ${act}`, applies: false, expected: "되지 않는다" },
  ] };
}

/** "예식일까지 남은 날을 D-day로 보여 준다" */
function dDay(text: string): Situations | undefined {
  const m = text.match(/([가-힣]{1,6}(?:일|날))까지\s+(?:남은 (?:날|일수|기간)|며칠)/);
  if (!m || /"/.test(text) || !/(보여|표시|나온|D-?day|디데이)/i.test(text)) return undefined;
  const day = m[1];
  return { axis: "경계값", note: `${day}까지 남은 날`, ask: `${josa(day, "이", "가")} 지난 뒤에는 남은 날 자리가`, points: [
    { label: "전날", value: `${day} 하루 전`, applies: true, expected: "하루 남았다고 나온다(D-1)" },
    { label: "당일", value: `${day} 당일`, applies: true, expected: "오늘이라고 나온다(D-DAY). 하루 남았거나 지났다고 나오지 않는다" },
    { label: "지난 뒤", value: `${day} 다음 날`, applies: false, open: true, expected: "음수나 깨진 값이 나오지 않는다. 무엇이 나오는지 기록해 PM에게 확인한다" },
    { label: "자정을 넘김", value: "화면을 켜 둔 채 밤 12시가 지남", applies: true, expected: "다시 들어오면 하루 줄어 있다" },
  ] };
}

/** "복사 버튼을 누르면 계좌번호가 복사된다" */
function copied(text: string): Situations | undefined {
  const m = text.match(/(?:누르|탭하|클릭하|선택하)면\s+([가-힣]+(?: [가-힣]+)?)[이가]\s*(?:자동으로 )?복사된다/) ?? text.match(/([가-힣]+(?: 번호| 주소| 링크)?)[을를]\s*(?:한 번에 )?복사할 수 있/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1].trim();
  return { axis: "경계값", note: `${what} 복사`, points: [
    { label: "다른 앱에 붙여 넣기", value: `${what} 복사 뒤 다른 앱에 붙여 넣기`, applies: true, expected: `화면에 나온 ${what}${"과와".includes(josa(what, "과", "와").slice(-1)) ? josa(what, "과", "와").slice(-1) : "와"} 한 글자도 다르지 않다. 앞뒤에 빈칸이 붙지 않는다` },
    { label: "복사했다는 안내", value: `${what} 복사 버튼 누름`, applies: true, expected: "복사됐다는 것을 바로 알 수 있다" },
    { label: "여러 개일 때", value: `${josa(what, "이", "가")} 여러 개일 때 두 번째 것 복사`, applies: true, expected: "두 번째 것이 복사된다" },
  ] };
}

/** "본인을 포함해 최대 5명까지": 본인을 넣어 세는지에서 하나씩 어긋난다 */
function withMe(text: string): Situations | undefined {
  const m = text.match(/(본인|자신|신청자|예약자|대표자)[을를]?\s*(포함|제외)(?:해|하여|한|하고)?\s*(?:최대 |총 )?(\d+)\s*(명|인)(?:까지)?/);
  if (!m || /"/.test(text) || Number(m[3]) < 2) return undefined;
  const [, me, how, num, unit] = m;
  const others = Number(num) - (how === "포함" ? 1 : 0);
  return { axis: "경계값", note: `${me} ${how} ${num}${unit}`, ask: `${me} 말고 ${others + 1}${josa(unit, "을", "를")} 넣으려고 하면`, points: [
    { label: `${me}만`, value: `${me} 혼자(다른 사람 0${unit})`, applies: true, expected: "된다" },
    { label: "꽉 채움", value: `${me}과 다른 사람 ${others}${unit}`.replace("자과", "자와"), applies: true, expected: `된다. 모두 ${others + 1}${unit}으로 센다` },
    { label: "한 명 넘침", value: `${me}과 다른 사람 ${others + 1}${unit}`.replace("자과", "자와"), applies: false, expected: `막히고, ${me}을 ${how === "포함" ? "넣어" : "빼고"} ${num}${unit}까지라는 것을 알 수 있다`.replace("자을", "자를") },
  ] };
}

/** "카카오톡으로 공유하면 대표 사진과 날짜가 미리보기로 나온다" */
function sharedCard(text: string): Situations | undefined {
  const m = text.match(/(카카오톡|카톡|문자|메신저|라인|SNS)[^."]*?(?:공유하|보내)면\s+([^."]+?)[이가]\s*미리 ?보기/);
  if (!m || /"/.test(text)) return undefined;
  const [, via, what] = m;
  return { axis: "경계값", note: `${via} 미리보기`, ask: `이미 공유한 뒤 ${josa(what.trim(), "을", "를")} 바꾸면 먼저 보낸 미리보기는`, points: [
    { label: "처음 공유", value: `${via}으로 공유`.replace("자으로", "자로").replace("저으로", "저로"), applies: true, expected: `${josa(what.trim(), "이", "가")} 미리보기에 나온다` },
    { label: "바꾼 뒤 다시 공유", value: `${josa(what.trim(), "을", "를")} 바꾸고 다시 공유`, applies: true, expected: "옛 내용이 아니라 바꾼 내용이 나온다" },
    { label: "받은 사람이 엶", value: "앱이 없거나 로그인하지 않은 사람이 미리보기를 누름", applies: true, expected: "공유한 화면이 바로 열린다" },
  ] };
}

/** "배경 음악은 처음에 꺼져 있고 버튼을 눌러야 나온다" */
function offAtFirst(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[은는]\s+(?:처음에는?|기본으로|기본적으로)\s*(꺼져|켜져)\s*있/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, how] = m;
  const [now, other] = how === "꺼져" ? ["꺼져", "켜"] : ["켜져", "꺼"];
  return { axis: "경계값", note: `${what}의 처음 상태`, ask: `${josa(what, "을", "를")} ${other === "켜" ? "켠" : "끈"} 뒤 나갔다가 다시 들어오면`, points: [
    { label: "처음 들어옴", value: "처음 들어온 화면에서 아무것도 누르지 않음", applies: true, expected: `${josa(what, "이", "가")} ${now} 있다` },
    { label: "한 번 누름", value: `버튼을 눌러 ${other === "켜" ? "켬" : "끔"}`, applies: false, expected: `${josa(what, "이", "가")} ${other === "켜" ? "켜지고" : "꺼지고"}, 버튼 모양도 바뀐다` },
    { label: "다시 누름", value: "버튼을 두 번 누름", applies: true, expected: `${josa(what, "이", "가")} 다시 ${now} 있다` },
    { label: "다시 들어옴", value: `${other === "켜" ? "켠" : "끈"} 뒤 나갔다가 다시 들어옴`, applies: true, open: true, expected: "바꾼 상태가 이어지는지 기록해 PM에게 확인한다" },
  ] };
}

/** "미세먼지는 0~30 좋음, 31~80 보통, 81 이상 나쁨으로 표시한다": 등급이 바뀌는 자리마다 */
function gradeBands(text: string): Situations | undefined {
  if (!/(표시|나눈|구분|보여|분류)/.test(text) || /"/.test(text)) return undefined;
  const bands = [...text.matchAll(/(\d+)\s*[~∼–-]\s*(\d+)\s*(?:점|㎍\/㎥)?(?:은|는|이면|:)?\s+(매우 [가-힣]+?|아주 [가-힣]+?|[가-힣]+?)(?=,|으로|로 |이고|이며|\s|$)/g)].map((m) => ({ from: Number(m[1]), to: Number(m[2]), name: m[3] }));
  if (bands.length < 2 || bands.some((b, i) => b.from > b.to || (i > 0 && b.from !== bands[i - 1].to + 1))) return undefined;
  const top = text.match(/(\d+)\s*(?:점)?\s*이상(?:은|이면)?\s+(매우 [가-힣]+?|아주 [가-힣]+?|[가-힣]+?)(?=,|으로|로 |이고|이며|\s|$)/);
  const last = bands[bands.length - 1];
  const points = bands.flatMap((b) => [...new Set([b.from, b.to])].map((v) => ({ label: `${b.name} ${v === b.from ? "시작" : "끝"} (${v})`, value: String(v), applies: true, expected: `"${b.name}"${josa(b.name, "으로", "로").slice(b.name.length)} 표시된다` })));
  if (top && Number(top[1]) === last.to + 1) points.push({ label: `${top[2]} 시작 (${top[1]})`, value: top[1], applies: true, expected: `"${top[2]}"${josa(top[2], "으로", "로").slice(top[2].length)} 표시된다` });
  return { axis: "경계값", note: bands.map((b) => b.name).join("/"), ask: "값을 받지 못했거나 정한 범위를 벗어나면", points };
}

/** "시간별 예보는 24시간까지 옆으로 밀어서 본다": 넘기면 막히는 것이 아니라 거기서 끝난다 */
function scrollSpan(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+별 [가-힣]+|[가-힣]+)[은는]\s+(?:최대 )?(\d+)\s*(시간|일|주)(?:까지|치를?)\s+(?:옆으로 |좌우로 |위아래로 )?(?:밀어서?|넘겨서?|스크롤(?:해서|하여)?)\s*(?:볼 수 있|본|보여)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, n, unit] = m;
  return { axis: "경계값", note: `${what} ${n}${unit}`, points: [
    { label: "맨 앞", value: "화면을 처음 엶", applies: true, expected: `지금부터의 ${josa(what, "이", "가")} 맨 앞에 나온다. 이미 지난 것이 먼저 나오지 않는다` },
    { label: "맨 끝", value: "끝까지 밀기", applies: true, expected: `${n}${unit}째까지 빠진 칸 없이 나오고 거기서 멈춘다` },
    { label: "날짜가 바뀌는 곳", value: "밤 12시를 지나는 곳까지 밀기", applies: true, expected: "날짜가 바뀐 것을 알 수 있다" },
  ] };
}

/** "영하 기온은 앞에 -를 붙여 표시한다" */
function minusSign(text: string): Situations | undefined {
  if (!/(영하|음수|마이너스|0보다 작)[^.]*(?:-|−|마이너스|빼기)[^.]*(표시|붙|나온|보여)/.test(text) || /"/.test(text)) return undefined;
  return { axis: "경계값", note: "0 앞뒤의 부호", points: [
    { label: "0", value: "0", applies: false, expected: "부호 없이 0으로 나온다" },
    { label: "바로 아래", value: "-1", applies: true, expected: "-1로 나온다" },
    { label: "바로 위", value: "1", applies: false, expected: "부호 없이 1로 나온다" },
    { label: "반올림하면 0", value: "-0.4", applies: true, expected: "정수로 보여 준다면 -0이 아니라 0으로 나온다" },
    { label: "두 자리", value: "-15", applies: true, expected: "부호와 숫자가 줄이 나뉘거나 잘리지 않는다" },
  ] };
}

/** "기온은 섭씨와 화씨로 바꿔 볼 수 있다" */
function tempUnit(text: string): Situations | undefined {
  if (!/섭씨/.test(text) || !/화씨/.test(text) || !/(바꾸|바꿔|전환|선택|고를)/.test(text) || /"/.test(text)) return undefined;
  return { axis: "경계값", note: "섭씨와 화씨", ask: "섭씨와 화씨를 바꿀 때 소수점은(반올림, 버림)", points: [
    { label: "어는점", value: "0℃", applies: true, expected: "화씨로 바꾸면 32℉로 나온다" },
    { label: "두 값이 같은 온도", value: "-40℃", applies: true, expected: "화씨로 바꾸면 -40℉로 나온다" },
    { label: "바꿨다가 되돌림", value: "21℃를 화씨로 바꿨다가 다시 섭씨로", applies: true, expected: "처음과 같은 21℃로 돌아온다" },
    { label: "화면 전체", value: "화씨로 바꾼 뒤 다른 화면과 알림, 위젯", applies: true, expected: "모두 화씨로 나오고, 앱을 껐다 켜도 그대로다" },
  ] };
}

/** "인터넷이 끊기면 마지막으로 받은 날씨를 보여 준다": 받은 것이 하나도 없는 때가 빠지기 쉽다 */
function lastKnown(text: string): Situations | undefined {
  const m = text.match(/(?:인터넷|네트워크|통신|연결)[이가]?\s*(?:끊기|끊어지|안 되|없으|없)면\s+(?:마지막으로|마지막에|이전에|전에)\s*(?:받은|본|불러온|저장된|저장한)\s+([가-힣]+)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1].replace(/[와과을를]$/, "");
  return { axis: "경계값", note: "인터넷이 끊길 때", ask: `한 번도 ${josa(what, "을", "를")} 받지 못한 채 인터넷이 끊겨 있으면`, points: [
    { label: "받은 뒤 끊김", value: `${josa(what, "을", "를")} 받은 뒤 인터넷을 끔`, applies: true, expected: `마지막 ${josa(what, "이", "가")} 나오고, 지금 값이 아니라는 것을 알 수 있다` },
    { label: "처음부터 끊김", value: "설치한 뒤 인터넷 없이 처음 엶", applies: false, open: true, expected: "빈 화면이나 0으로 나오지 않는다. 무엇이 나오는지 기록해 PM에게 확인한다" },
    { label: "다시 연결", value: "끊긴 화면을 둔 채 인터넷을 켬", applies: false, expected: "새 값으로 바뀌고 끊겼다는 표시가 사라진다" },
  ] };
}

/** "특보가 발효되면 맨 위에 표시하고 해제되면 사라진다" */
function raisedCleared(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[이가]\s*(발효|발령|발생|시작)(?:되|하)면\s+[^."]*(?:표시|보여|띄우|나오|알리)[^."]*(해제|종료|끝나|복구)(?:되|하)?면\s+[^."]*(?:사라|없어|숨|내려|지워)/);
  if (!m) return undefined;
  const [, what, on, off] = m;
  return { axis: "경계값", note: `${what} ${on}과 ${off}`, ask: `${josa(what.split(" ").at(-1)!, "이", "가")} 두 가지 이상 함께 ${on}되면`, points: [
    { label: `${on} 전`, value: `${josa(what, "이", "가")} 없는 상태`, applies: false, expected: "표시도 빈 자리도 없다" },
    { label: `${on} 중`, value: `${what} ${on}`, applies: true, expected: "표시된다" },
    { label: "화면을 보는 중", value: `화면을 켜 둔 채 ${what} ${on}`, applies: true, expected: "다시 들어오지 않아도 표시된다" },
    { label: `${off} 뒤`, value: `${what} ${off.replace("끝나", "종료")}`, applies: false, expected: "표시가 사라지고, 다시 들어와도 나오지 않는다" },
  ] };
}

/** "위젯은 1시간마다 새로 고친다" */
function widgetEvery(text: string): Situations | undefined {
  const m = text.match(/위젯[은이]?\s+(\d+)\s*(시간|분)마다\s*(?:자동으로 )?(?:새로 ?고|업데이트|갱신)/);
  if (!m || /"/.test(text)) return undefined;
  const gap = `${m[1]}${m[2]}`;
  return { axis: "경계값", note: `위젯 ${gap}마다`, points: [
    { label: "앱을 열지 않음", value: `앱을 열지 않은 채 값이 바뀌고 ${josa(gap, "이", "가")} 지남`, applies: true, expected: "위젯이 바뀐 값으로 나온다" },
    { label: "기기를 다시 켬", value: "기기를 껐다 켬", applies: true, expected: "위젯이 비지 않고 값이 나오며, 새로 고침도 이어진다" },
    { label: "앱에서 먼저 바뀜", value: "앱을 열어 새 값을 받은 뒤 위젯을 봄", applies: true, expected: "앱과 위젯의 값이 다르지 않다" },
    { label: "절전 모드", value: `절전 모드에서 ${josa(gap, "이", "가")} 지남`, applies: true, expected: "늦어지더라도 언제 받은 값인지 알 수 있다" },
  ] };
}

/** "최근 목적지는 20개까지 저장하고 넘으면 오래된 것부터 지운다" */
function keepLatest(text: string): Situations | undefined {
  const m = text.match(/(?:([가-힣]+(?: [가-힣]+)?)[은는]\s+)?(?:최근 |최대 )?(\d+)\s*(개|건|곳|명|장|곡)까지(?:만)?\s*(?:저장|보관|기록|남기|보여|표시)[^."]*?(?:넘으|초과하|넘치|가득 차)면\s+(?:가장 )?(?:오래된|먼저)/);
  if (!m || /"/.test(text) || Number(m[2]) < 2) return undefined;
  const [, what = "항목", num, unit] = m;
  const n = Number(num);
  return { axis: "경계값", note: `최근 ${n}${unit}만`, points: [
    { label: "꽉 참", value: `서로 다른 ${what} ${n}${unit}`, applies: false, expected: `${n}${josa(unit, "이", "가")} 모두 남아 있다` },
    { label: "하나 더", value: `서로 다른 ${what} ${n + 1}${unit}`, applies: true, expected: `맨 처음 것만 사라지고 ${n}${josa(unit, "이", "가")} 남는다. 막히거나 오류가 나지 않는다` },
    { label: "이미 있는 것을 다시", value: `꽉 찬 뒤 그 안에 있는 것을 다시 씀`, applies: false, expected: "두 번 나오지 않고 맨 앞으로 온다. 다른 것이 지워지지 않는다" },
  ] };
}

/** "경로에서 50m 이상 벗어나면 다시 찾는다": 위치 오차로 잠깐 튀는 때가 빠지기 쉽다 */
function offRoute(text: string): Situations | undefined {
  const m = text.match(/(경로|구역|안전 ?구역|범위|코스|차로)(?:에서|를|을)\s+(\d+)\s*(m|미터|km)\s*(이상|넘게|초과)?\s*벗어나면\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const [, line, num, unit, how, act] = m;
  const n = Number(num);
  const over = how === "넘게" || how === "초과";
  return { axis: "경계값", note: `${line}에서 ${n}${unit}`, points: [
    { label: "덜 벗어남", value: `${over ? n : n - 1}${unit} 벗어남`, applies: false, expected: `다음이 일어나지 않는다: ${act.trim()}` },
    { label: "기준만큼 벗어남", value: `${over ? n + 1 : n}${unit} 벗어남`, applies: true, expected: `다음이 일어난다: ${act.trim()}` },
    { label: "위치가 잠깐 튐", value: "가만히 있는데 위치가 한 번 멀리 찍혔다가 바로 돌아옴", applies: false, open: true, expected: "잠깐 튄 것으로도 일어나는지 기록해 PM에게 확인한다" },
    { label: "인터넷 없이 벗어남", value: "인터넷이 끊긴 채 벗어남", applies: true, expected: "앱이 멈추지 않고, 할 수 없는 일이 있으면 알 수 있다" },
  ] };
}

/** "GPS가 끊기면 마지막 속도로 위치를 추정한다" */
function gpsLost(text: string): Situations | undefined {
  const m = text.match(/(GPS|위치 신호|위성 신호)[가이]?\s*(?:끊기|끊어지|안 잡히|약하|없으)면\s+([^."]+)/i);
  if (!m || /"/.test(text)) return undefined;
  const act = m[2].trim();
  return { axis: "경계값", note: "GPS가 끊길 때", ask: "GPS가 오래(예: 10분 넘게) 돌아오지 않으면", points: [
    { label: "끊김", value: "움직이는 중에 GPS가 끊김", applies: true, expected: `다음이 일어난다: ${act}` },
    { label: "다시 잡힘", value: "끊겼던 GPS가 다시 잡힘", applies: false, expected: "진짜 위치로 바로 바뀐다. 옛 위치와 오가며 흔들리지 않는다" },
    { label: "멈춘 채 끊김", value: "차가 멈춰 있는데 GPS가 끊김", applies: true, expected: "화면의 위치가 저절로 앞으로 가지 않는다" },
    { label: "처음부터 안 잡힘", value: "지하 주차장에서 앱을 켬", applies: true, open: true, expected: "엉뚱한 위치에서 시작하지 않는다. 무엇을 보여 주는지 기록해 PM에게 확인한다" },
  ] };
}

/** "무료 도로 우선을 켜면 유료 도로를 피한다" */
function avoidWhenOn(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+){0,2})[을를]\s*(?:켜|선택하|고르)면\s+([가-힣]+(?: [가-힣]+)?)[을를은는]\s*(?:피한|피하|제외|빼고|뺀)/);
  if (!m || /"/.test(text)) return undefined;
  const [, option, what] = m;
  return { axis: "경계값", note: `${option} 켬과 끔`, ask: `${option}을 켰는데 ${josa(what, "을", "를")} 빼면 남는 것이 하나도 없으면`.replace(/^(\S.*?)을 켰/, (_, o) => `${josa(o, "을", "를")} 켰`), points: [
    { label: "켬", value: `${josa(option, "을", "를")} 켬`, applies: true, expected: `${josa(what, "이", "가")} 나오지 않는다` },
    { label: "끔", value: `${josa(option, "을", "를")} 끔`, applies: false, expected: `${what}도 함께 나온다` },
    { label: "쓰는 중에 켬", value: `결과를 보는 중에 ${josa(option, "을", "를")} 켬`, applies: true, expected: "보던 결과가 바로 바뀐다" },
    { label: "앱을 다시 켬", value: `${josa(option, "을", "를")} 켠 뒤 앱을 껐다 켬`, applies: true, expected: "켠 채로 남아 있다" },
  ] };
}

/** "해가 지면 화면이 어두운 색으로 바뀐다" */
function bySun(text: string): Situations | undefined {
  const m = text.match(/(해가 지|해 지|해가 뜨|일몰|일출)(?:면|(?:이|가)? ?되면| 후에는?| 뒤에는?)\s+([^."]+)/);
  if (!m) return undefined;
  const set = /지|몰/.test(m[1]);
  const [now, back] = set ? ["해가 진", "해가 뜬"] : ["해가 뜬", "해가 진"];
  const act = m[2].trim();
  return { axis: "경계값", note: `${now} 뒤`, ask: `시각은 계절과 지역마다 다른데 ${josa(now.replace("해가 ", "").replace("진", "해 지는 때").replace("뜬", "해 뜨는 때"), "은", "는")} 무엇을 기준으로 정하는지에 따라`, points: [
    { label: "직전", value: `${now.replace("진", "지기").replace("뜬", "뜨기")} 1분 전`, applies: false, expected: `다음이 일어나지 않는다: ${act}` },
    { label: "직후", value: `${now} 1분 뒤`, applies: true, expected: `다음이 일어난다: ${act}` },
    { label: "켜 둔 채 넘김", value: `화면을 켜 둔 채 ${now} 때를 넘김`, applies: true, expected: "다시 들어오지 않아도 바뀐다. 쓰던 내용은 그대로다" },
    { label: "되돌아옴", value: `${back} 뒤`, applies: false, expected: "원래대로 돌아온다" },
  ] };
}

/** "음성 안내 중에 음악 소리를 줄인다" */
function quieter(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)\s*(?:중에는?|동안(?:에는?)?|하는 동안)\s+([가-힣]+(?: [가-힣]+)?)?\s*(?:소리|음량|볼륨)[를을이가]\s*(?:잠시 |자동으로 )?(?:줄|낮|작아)/);
  if (!m || /"/.test(text)) return undefined;
  const [, when, what = "다른 앱"] = m;
  return { axis: "경계값", note: `${when} 중 소리`, ask: `통화 중에 ${josa(when, "이", "가")} 나와야 하면`, points: [
    { label: "시작할 때", value: `${what} 재생 중에 ${when} 시작`, applies: true, expected: `${what} 소리가 작아지고 ${josa(when, "이", "가")} 잘 들린다` },
    { label: "끝난 뒤", value: `${when} 끝남`, applies: false, expected: "처음 크기로 돌아온다" },
    { label: "이어서 나옴", value: `${josa(when, "이", "가")} 연달아 두 번 나옴`, applies: true, expected: "끝난 뒤 처음 크기로 돌아온다. 점점 더 작아지지 않는다" },
    { label: "꺼 둔 채", value: `${josa(what, "을", "를")} 틀지 않은 채 ${when} 시작`, applies: false, expected: `${josa(what, "이", "가")} 저절로 켜지지 않는다` },
  ] };
}

/** "초대받은 사람은 수락, 거절, 미정 중 하나로 답한다" */
function replyOneOf(text: string): Situations | undefined {
  const m = text.match(/((?:[가-힣]+\s*[,·/]\s*)+[가-힣]+)\s*(?:중|가운데)(?:에서)?\s*(?:하나[로를]?\s*)?(?:답한|답할|응답|회신)/);
  if (!m || /"/.test(text)) return undefined;
  const list = m[1].split(/\s*[,·/]\s*/);
  return { axis: "경계값", note: list.join("/"), ask: "답한 뒤에 약속의 시각이나 장소가 바뀌면", points: [
    ...list.map((x) => ({ label: x, value: `${josa(x, "으로", "로")} 답함`, applies: true, expected: `"${x}"${josa(x, "이라고", "라고").slice(x.length)} 저장되고, 물어본 사람에게도 그렇게 보인다` })),
    { label: "아직 답하지 않음", value: "답하지 않은 상태", applies: false, expected: `${list.join(", ")} 어느 것으로도 세지 않고 아직 답하지 않은 것으로 구분된다` },
    { label: "답을 바꿈", value: `${josa(list[0], "으로", "로")} 답했다가 ${josa(list[1], "으로", "로")} 바꿈`, applies: true, expected: "마지막 답 하나만 남고 양쪽 화면이 같다" },
  ] };
}

/** "일정은 매주, 매월, 매년 반복할 수 있다" */
function repeatKinds(text: string): Situations | undefined {
  const kinds = [...new Set([...text.matchAll(/매일|매주|매월|매달|매년/g)].map((m) => m[0]))];
  if (kinds.length < 2 || !/반복/.test(text) || /"/.test(text)) return undefined;
  const DATES: Record<string, [string, string]> = {
    매일: ["12월 31일에 매일 반복 시작", "해가 바뀐 1월 1일에도 이어서 나온다"],
    매주: ["일요일에 매주 반복 시작", "다음 주 같은 요일에 나온다. 달이 바뀌어도 요일이 밀리지 않는다"],
    매월: ["15일에 매월 반복 시작", "다음 달 같은 날짜에 한 번만 나온다"],
    매달: ["15일에 매달 반복 시작", "다음 달 같은 날짜에 한 번만 나온다"],
    매년: ["2월 29일에 매년 반복 시작", "윤년이 아닌 해에 언제 나오는지(2월 28일, 3월 1일, 나오지 않음) 기록해 PM에게 확인한다"],
  };
  return { axis: "경계값", note: kinds.join("/"), ask: "반복이 끝나는 날을 정하지 않으면 언제까지 만들어지고,", points: kinds.map((k) => ({ label: k, value: DATES[k][0], applies: true, expected: DATES[k][1], ...(k === "매년" && { open: true }) })) };
}

/** "31일이 없는 달에는 마지막 날에 표시한다" */
function noSuchDay(text: string): Situations | undefined {
  const m = text.match(/(29|30|31)일이 없는 달(?:에는?|은|이면)\s+([^."]+)/);
  if (!m) return undefined;
  const act = m[2].trim();
  const day = Number(m[1]);
  return { axis: "경계값", note: `${day}일이 없는 달`, points: [
    { label: "있는 달", value: `${day === 31 ? "3월 31일" : `3월 ${day}일`}`, applies: false, expected: `${day}일 그대로 한 번만 나온다` },
    ...(day === 31 ? [{ label: "30일까지인 달", value: "4월", applies: true, expected: `4월 30일을 기준으로: ${act}` }] : []),
    { label: "2월", value: "2월(윤년이 아닌 해)", applies: true, expected: `2월 28일을 기준으로: ${act}` },
    ...(day > 29 ? [{ label: "윤년 2월", value: "2월(윤년)", applies: true, expected: `2월 29일을 기준으로: ${act}` }] : []),
    { label: "그다음 달", value: "2월을 지난 3월", applies: false, expected: `다시 ${day}일로 돌아온다. 28일로 굳어지지 않는다` },
  ] };
}

/** "종료 시각은 시작 시각보다 늦어야 한다" */
function laterThan(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)\s*(시각|시간|날짜|일시|일)[은는]\s+([가-힣]+)\s*(?:시각|시간|날짜|일시|일)\s*보다\s+(늦|뒤|이후|나중|빨|빠|앞|이전)/);
  if (!m || /"/.test(text)) return undefined;
  const [, a, kind, b, dir] = m;
  const late = /늦|뒤|이후|나중/.test(dir);
  const day = kind === "날짜" || kind === "일";
  const [name, base] = [`${a} ${kind}`.replace(/ 일$/, "일"), `${b} ${kind}`.replace(/ 일$/, "일")];
  const gap = day ? "하루" : "1분";
  const say = (ok: boolean) => (ok ? "저장된다" : `저장되지 않고 ${josa(name, "을", "를")} 고치라고 알려 준다`);
  return { axis: "경계값", note: `${name}과 ${base}`.replace(/^(.*?)과 /, (_, x) => `${josa(x, "과", "와")} `), ask: `${josa(name, "이", "가")} ${josa(base, "과", "와")} 같으면`, points: [
    { label: `${gap} 늦음`, value: `${base}보다 ${gap} 늦은 ${name}`, applies: late, expected: say(late) },
    { label: "같음", value: `${josa(base, "과", "와")} 같은 ${name}`, applies: false, open: true, expected: "문장대로면 저장되지 않는다. 실제 동작을 기록해 PM에게 확인한다" },
    { label: `${gap} 빠름`, value: `${base}보다 ${gap} 빠른 ${name}`, applies: !late, expected: say(!late) },
    { label: "먼저 고른 뒤 바꿈", value: `${josa(name, "을", "를")} 고른 뒤 ${josa(base, "을", "를")} 그보다 ${late ? "늦게" : "빠르게"} 바꿈`, applies: false, expected: `어긋난 채 저장되지 않는다. ${josa(name, "이", "가")} 함께 바뀌거나 알려 준다` },
    ...(day ? [] : [{ label: "자정을 넘김", value: late ? "23:30에 시작해 다음 날 00:30에 끝남" : "다음 날 00:30과 전날 23:30", applies: true, expected: "날짜까지 견주어 저장된다. 시각만 보고 막지 않는다" }]),
  ] };
}

/** "이 일정만 지울지 앞으로의 일정도 지울지 고른다" */
function thisOrAll(text: string): Situations | undefined {
  const m = text.match(/반복[^.]*?(지우|지울|삭제|고치|고칠|수정|바꾸|바꿀)[^.]*?(?:이|그)\s*(일정|예약|알림|할 일|회의|수업)?\s*만[^.]*?(앞으로|이후|모든|전체|나머지)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[2] ?? "일정";
  const did = /지|삭제/.test(m[1]) ? "지움" : "고침";
  const gone = did === "지움" ? "사라지고" : "바뀌고";
  return { axis: "경계값", note: "이것만 / 뒤까지", points: [
    { label: "이것만", value: `가운데 것 하나를 '이 ${what}만'으로 ${did}`, applies: true, expected: `그날 것만 ${gone} 앞뒤 ${josa(what, "은", "는")} 그대로다` },
    { label: "뒤까지", value: `가운데 것에서 '${m[3]}'까지 ${did}`, applies: true, expected: m[3] === "앞으로" || m[3] === "이후" ? `그날부터 뒤가 ${gone} 지난 ${josa(what, "은", "는")} 남는다` : `반복된 것이 모두 ${gone} 남는 것이 없다` },
    { label: "하나를 따로 고친 뒤", value: `하나만 시각을 바꾼 뒤 나머지를 ${did}`, applies: true, open: true, expected: "따로 고친 것도 함께 바뀌는지 기록해 PM에게 확인한다" },
    { label: "취소", value: "고르는 창을 닫음", applies: false, expected: `아무것도 ${did === "지움" ? "지워지지" : "바뀌지"} 않는다` },
  ] };
}

/** "일정을 끌어서 다른 날로 옮길 수 있다" */
function dragDay(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[을를]\s*(?:끌어서?|드래그(?:해서|하여|로)?)\s*(?:놓아 |놓으면 )?다른\s*(날짜?|시간|칸|목록|단계|열)(?:으로|로|에)\s*옮/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, to] = m;
  return { axis: "경계값", note: `다른 ${josa(to, "으로", "로")} 끌기`, points: [
    { label: "옮김", value: `다른 ${josa(to, "으로", "로")} 끌어 놓음`, applies: true, expected: `놓은 곳으로 옮겨지고 나머지 내용은 그대로다. 다시 들어와도 그 자리다` },
    { label: "제자리", value: "끌다가 원래 자리에 놓음", applies: false, expected: "아무것도 바뀌지 않는다" },
    { label: "밖에 놓음", value: "옮길 수 없는 곳에 놓음", applies: false, expected: `원래 자리로 돌아온다. ${josa(what, "이", "가")} 사라지지 않는다` },
    ...(/날/.test(to) ? [{ label: "안 보이는 달로", value: "화면 끝까지 끌어 다음 달로 옮김", applies: true, open: true, expected: "다음 달로 넘어가 옮길 수 있는지 기록해 PM에게 확인한다" }] : []),
    { label: "저장 실패", value: "인터넷을 끈 채 옮김", applies: true, expected: "옮겨진 것처럼 보이다가 말없이 되돌아가지 않고 알려 준다" },
  ] };
}

/** "음력 생일을 등록하면 해마다 양력 날짜로 바꿔 표시한다" */
function lunarDay(text: string): Situations | undefined {
  if (!/음력/.test(text) || !/양력|해마다|매년/.test(text) || /"/.test(text)) return undefined;
  return { axis: "경계값", note: "음력 날짜", ask: "윤달에 태어났으면 윤달이 없는 해에는 언제로 보고,", points: [
    { label: "해마다 다름", value: "음력 8월 15일을 2025년과 2026년에 봄", applies: true, expected: "2025년은 양력 10월 6일, 2026년은 양력 9월 25일로 나온다" },
    { label: "이듬해로 넘어감", value: "음력 12월 말일", applies: true, expected: "양력으로 이듬해 1~2월에 나온다. 한 해에 두 번 나오거나 없는 해가 있으면 음력 달력과 같다" },
    { label: "음력 30일", value: "음력 30일이 없는 달의 30일", applies: true, open: true, expected: "그달의 마지막 날로 보는지 기록해 PM에게 확인한다" },
    { label: "윤달", value: "윤달(예: 2025년 윤6월)에 태어난 생일", applies: true, open: true, expected: "윤달이 없는 해에 언제 나오는지 기록해 PM에게 확인한다" },
  ] };
}

/** "운송장 번호는 숫자 12자리다": 길이만이 아니라 숫자가 아닌 것과 붙여 넣은 모양이 빠지기 쉽다 */
function exactDigits(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[은는]\s+숫자\s*(\d+)\s*자리(?:다|이다|로|여야|만|입니다)/);
  if (!m || /"/.test(text) || Number(m[2]) < 3 || Number(m[2]) > 30) return undefined;
  const [, what, num] = m;
  const n = Number(num);
  const run = (k: number) => Array.from({ length: k }, (_, i) => (i + 1) % 10).join("");
  const no = "받아들여지지 않고 무엇이 틀렸는지 알 수 있다";
  return { axis: "경계값", note: `${what} ${n}자리`, ask: `${josa(what, "이", "가")} ${n}자리가 아니거나 숫자가 아닌 글자가 섞이면`, points: [
    { label: `${n - 1}자리`, value: run(n - 1), applies: false, expected: no },
    { label: `${n}자리`, value: run(n), applies: true, expected: "받아들여진다" },
    { label: `${n + 1}자리`, value: run(n + 1), applies: false, expected: "마지막 숫자가 말없이 잘려 다른 번호가 되지 않는다. 입력되지 않거나 알려 준다" },
    { label: "0으로 시작", value: `0${run(n - 1)}`, applies: true, expected: "맨 앞의 0이 사라지지 않는다" },
    { label: "글자가 섞임", value: `${run(n - 1)}A`, applies: false, expected: no },
    { label: "붙여 넣음", value: ` ${run(n).replace(/(\d{4})(?=\d)/g, "$1-")} `, applies: true, open: true, expected: "하이픈과 앞뒤 빈칸을 빼고 받는지 기록해 PM에게 확인한다" },
  ] };
}

/** "상태는 접수, 이동 중, 배송 완료 순서로 바뀐다". 화살표로 적은 순서는 rules.ts가 다룬다 */
function inOrder(text: string): Situations | undefined {
  const m = text.match(/(?:([가-힣]+(?: [가-힣]+)?)[은는]\s+)?((?:[가-힣]+(?: [가-힣]+)?\s*,\s*){2,}[가-힣]+(?: [가-힣]+)?)\s*순(?:서)?(?:대)?로\s*(?:바뀐|바뀌|진행|넘어|변경|변한)/);
  if (!m || /"/.test(text)) return undefined;
  const list = m[2].split(/\s*,\s*/);
  const last = list[list.length - 1];
  return { axis: "경계값", note: list.join(" → "), ask: `${josa(list[1], "을", "를")} 거치지 않고 ${josa(list[2], "이", "가")} 되거나, 앞 단계로 되돌려야 하면`, points: [
    ...list.slice(1).map((x, i) => ({ label: x, value: `${list[i]} 상태에서 다음 단계로 바뀜`, applies: true, expected: `"${x}"${josa(x, "으로", "로").slice(x.length)} 바뀌고, 열어 둔 화면에도 나온다` })),
    { label: "건너뜀", value: `${list[0]}에서 바로 ${josa(list[2], "으로", "로")} 바꾸려 함`, applies: false, open: true, expected: "막히는지, 건너뛸 수 있는지 기록해 PM에게 확인한다" },
    { label: "되돌아감", value: `${last} 뒤에 앞 단계의 소식이 늦게 들어옴`, applies: false, expected: `"${last}"에서 되돌아가지 않는다` },
  ] };
}

/** "오후 2시 전에 접수하면 그날 출발한다": 늦으면 막는 것이 아니라 다음 날로 넘어간다 */
function sameDayCutoff(text: string): Situations | undefined {
  const m = text.match(/(오전|오후)?\s*(\d{1,2})(?::(\d{2})|시(?:\s*(\d{1,2})분)?)\s*(전에?|이전에?|까지)\s+([가-힣]+)(?:하면|되면)\s+(?:그날|당일|오늘)(?:에)?\s+([^."]+)/)
    ?? text.match(/(오전|오후)?\s*(\d{1,2})(?::(\d{2})|시(?:\s*(\d{1,2})분)?)\s*(전|이전|까지)(?:의|에)?\s+(?:들어온 |한 )?([가-힣]+?)(?:분|건)?[은는]\s+(?:그날|당일|오늘)(?:에)?\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const h = Number(m[2]) + (m[1] === "오후" && Number(m[2]) < 12 ? 12 : 0);
  const at = h * 60 + Number(m[3] ?? m[4] ?? 0);
  if (at < 2 || at > 1437) return undefined;
  const clock = (x: number) => `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
  const [, , , , , how, what, act] = m;
  const incl = /^(까지|이전)/.test(how);
  return { axis: "경계값", note: `${clock(at)} 마감`, ask: `${clock(at)} 뒤나 쉬는 날에 ${what}하면`, points: [
    { label: "마감 직전", value: `${clock(at - 1)}에 ${what}`, applies: true, expected: `그날 ${act.trim()}` },
    { label: "마감 시각", value: `${clock(at)}에 ${what}`, applies: incl, ...(incl ? { open: true } : {}), expected: incl ? "그날로 치는지 기록해 PM에게 확인한다" : "그날이 아니라 다음 날로 넘어가고, 그것을 미리 알 수 있다" },
    { label: "마감 뒤", value: `${clock(at + 1)}에 ${what}`, applies: false, expected: "그날이 아니라 다음 날로 넘어가고, 그것을 미리 알 수 있다" },
    { label: "화면을 연 채 넘김", value: `${clock(at - 1)}에 화면을 열고 ${clock(at + 1)}에 ${what}`, applies: false, expected: "처음 본 안내가 아니라 실제로 누른 시각을 기준으로 한다" },
    { label: "쉬는 날 앞", value: `금요일 ${clock(at + 1)}에 ${what}`, applies: false, open: true, expected: "토요일인지 월요일인지 기록해 PM에게 확인한다" },
  ] };
}

/** "가로, 세로, 높이의 합이 160cm를 넘으면 추가 요금 3,000원을 받는다" */
function sumOver(text: string): Situations | undefined {
  const m = text.match(/((?:[가-힣]+\s*[,·]\s*)+[가-힣]+)의\s*합(?:계)?[이은]\s*(\d+)\s*(cm|mm|m|kg|g|점|개|명)[를을이가]?\s*(넘으면|초과하면|이상이면)\s+(?:추가\s*(?:요금|비용)|할증료?)\s*([\d,]+)\s*원/);
  if (!m || /"/.test(text)) return undefined;
  const parts = m[1].split(/\s*[,·]\s*/);
  const [max, unit, over, fee] = [Number(m[2]), m[3], m[4] !== "이상이면", m[5]];
  if (parts.length < 2 || max < parts.length * 10) return undefined;
  const split = (sum: number) => { const each = Math.floor(max / parts.length / 10) * 10; return parts.map((x, i) => `${x} ${i ? each : sum - each * (parts.length - 1)}${unit}`).join(", "); };
  const say = (paid: boolean) => (paid ? `추가 요금 ${fee}원이 한 번 붙고, 결제 전에 보인다` : "추가 요금이 붙지 않는다");
  return { axis: "경계값", note: `${parts.join("+")} ${max}${unit}`, ask: "처음 적은 크기와 실제로 잰 크기가 다르면", points: [
    { label: `합 ${max - 1}${unit}`, value: split(max - 1), applies: false, expected: say(false) },
    { label: `합 ${max}${unit}`, value: split(max), applies: !over, expected: say(!over) },
    { label: `합 ${max + 1}${unit}`, value: split(max + 1), applies: true, expected: say(true) },
    { label: "한쪽만 김", value: parts.map((x, i) => `${x} ${i ? 5 : max - 5 * (parts.length - 1) + 1}${unit}`).join(", "), applies: true, expected: `한 변이 아니라 합으로 따져 ${say(true)}` },
    { label: "소수", value: `모두 더해 ${max}.5${unit}`, applies: over, open: true, expected: "반올림해 재는지 기록해 PM에게 확인한다" },
  ] };
}

/** "제주와 도서 산간은 배송비 3,000원이 더 붙는다" */
function regionFee(text: string): Situations | undefined {
  const m = text.match(/((?:제주|도서|산간|섬|해외|수도권|지방)[가-힣,· ]*?)[은는에의]*\s+([가-힣]*(?:배송비|배송료|요금|운임))[가이를을은는]?\s*([\d,]+)\s*원[이을]?\s*(?:더|추가)/);
  if (!m || /"/.test(text)) return undefined;
  const [, zone, fee, won] = m;
  const first = zone.match(/제주|도서|섬|해외|산간/)?.[0] ?? zone;
  return { axis: "경계값", note: `${zone.trim()} 추가 ${fee}`, ask: `무료배송 조건을 채운 주문에도 ${zone.trim()} 추가 ${josa(fee, "이", "가")} 붙는지에 따라`, points: [
    { label: "해당 지역", value: `받는 곳: ${first === "제주" ? "제주시" : first === "도서" || first === "섬" ? "울릉도" : first === "산간" ? "산간 지역" : first}`, applies: true, expected: `${josa(fee, "이", "가")} ${won}원 더해지고, 결제 전에 따로 보인다` },
    ...(/제주/.test(zone) && /도서|섬/.test(zone) ? [{ label: "다른 해당 지역", value: "받는 곳: 울릉도", applies: true, expected: `${won}원이 한 번만 더해진다` }] : []),
    { label: "그 밖의 지역", value: "받는 곳: 서울", applies: false, expected: "더해지지 않는다" },
    { label: "주소를 바꿈", value: `${first}로 적었다가 서울로 바꿈`.replace(/산간로/, "산간으로"), applies: false, expected: "더해졌던 금액이 빠진다" },
  ] };
}

/** "기사 전화번호는 배송 당일에만 보인다" */
function shownOnDay(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[은는]\s+([가-힣]+)\s*당일에만\s*(?:보인|보이|보여|표시|노출|공개)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, day] = m;
  const [on, off] = [`${josa(what, "이", "가")} 보인다`, `${josa(what, "이", "가")} 보이지 않는다`];
  return { axis: "경계값", note: `${day} 당일만`, ask: `${josa(day, "이", "가")} 다음 날로 미뤄지면`, points: [
    { label: "전날", value: `${day} 전날 23:59`, applies: false, expected: `${off}. 언제부터 볼 수 있는지 알 수 있다` },
    { label: "당일", value: `${day} 당일 00:00`, applies: true, expected: on },
    { label: "다음 날", value: `${day} 다음 날 00:00`, applies: false, expected: off },
    { label: "켜 둔 채 넘김", value: "당일에 연 화면을 다음 날까지 켜 둠", applies: false, expected: `새로 열지 않아도 ${josa(what, "이", "가")} 사라진다` },
  ] };
}

/** "일요일과 공휴일에는 배송하지 않는다" */
function notOnDays(text: string): Situations | undefined {
  const m = text.match(/((?:(?:[월화수목금토일]요일|공휴일|주말|명절|휴일)\s*(?:과|와|,|·|및)?\s*)+)(?:에는|에|은|는)\s+([^."\d]*?(?:지 않는다|지 않습니다|쉰다|쉽니다|안 한다))/);
  if (!m || /"/.test(text)) return undefined;
  const days = m[1].match(/[월화수목금토일]요일|공휴일|주말|명절|휴일/g) ?? [];
  const act = m[2].trim();
  const WEEK = ["월요일", "화요일", "수요일", "목요일", "금요일", "토요일", "일요일"];
  const off = new Set(days.flatMap((d) => (d === "주말" ? ["토요일", "일요일"] : [d])));
  const open = [...WEEK].reverse().find((d) => !off.has(d)) ?? "수요일";
  const holiday = off.has("공휴일") || off.has("휴일");
  return { axis: "경계값", note: days.join("/"), ask: holiday ? "대체공휴일과 임시공휴일에는" : "그날이 공휴일이 아니어도 늘 그렇고, 미리 정해진 일이 그날에 걸리면", points: [
    ...[...off].map((d) => ({ label: d, value: d === "공휴일" || d === "휴일" ? "평일인 공휴일(예: 5월 5일)" : d === "명절" ? "설날 당일" : d, applies: true, expected: `${act}. 언제 되는지 알 수 있다` })),
    { label: "하는 날", value: open, applies: false, expected: "평소처럼 된다" },
    ...(holiday ? [{ label: "대체공휴일", value: "공휴일이 일요일과 겹쳐 월요일에 쉬는 날", applies: true, open: true, expected: "공휴일로 치는지 기록해 PM에게 확인한다" }] : []),
  ] };
}

/** "하루에 5명까지 보여 주고, 다음 날 낮 12시에 새로 채운다": 넘으면 막는 것이 아니라 그날은 더 없는 것이다 */
function dailyFill(text: string): Situations | undefined {
  const m = text.match(/(?:하루에?|매일)\s+(?:([가-힣]+(?: [가-힣]+)?)[을를은는]\s+)?(\d+)\s*(명|개|장|건|곡|편)(?:까지|씩)?\s*(?:만\s*)?(?:보여|추천|제공|채워)[^."]*?(?:(?:다음 ?날|매일)\s*)?(?:(낮|밤|오전|오후|새벽|아침)\s*)?(\d{1,2})시에?\s+(?:새로|다시)\s*(?:채운|채워|바뀐|바뀌|보여|나온|추천|준)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what = "항목", num, unit, part, hh] = m;
  const h = (Number(hh) % 12) + ((part === "오후" || (part === "낮" && Number(hh) < 12) || (part === "밤" && Number(hh) >= 6 && Number(hh) < 12) || (part === "낮" && Number(hh) === 12)) ? 12 : 0) + (!part && Number(hh) >= 12 ? 12 : 0);
  const clock = (x: number) => `${String(Math.floor(((x + 1440) % 1440) / 60)).padStart(2, "0")}:${String((x + 1440) % 60).padStart(2, "0")}`;
  const at = h * 60;
  return { axis: "경계값", note: `하루 ${num}${unit}, ${clock(at)}`, ask: `보여 줄 ${josa(what, "이", "가")} ${num}${unit}보다 적으면`, points: [
    { label: "마지막 하나", value: `${num}번째까지 봄`, applies: true, expected: `${num}${josa(unit, "이", "가")} 모두 다르고 빠짐없이 나온다` },
    { label: "다 본 뒤", value: `${num}${josa(unit, "을", "를")} 다 본 뒤 더 넘김`, applies: false, expected: "더 나오지 않고, 언제 새로 채워지는지 알 수 있다" },
    { label: "채우기 직전", value: `다음 날 ${clock(at - 1)}`, applies: false, expected: "아직 새로 나오지 않는다" },
    { label: "채우는 때", value: `다음 날 ${clock(at)}`, applies: true, expected: `새 ${num}${josa(unit, "이", "가")} 나온다. 어제 본 것이 다시 나오는지도 기록한다` },
    { label: "남긴 채 넘김", value: `2${unit}만 보고 다음 날 ${clock(at)}`, applies: true, open: true, expected: `남은 것에 더해지는지, ${num}${josa(unit, "으로", "로")} 새로 바뀌는지 기록해 PM에게 확인한다` },
  ] };
}

/** "서로 좋아요를 누르면 대화방이 열린다" */
function mutual(text: string): Situations | undefined {
  const m = text.match(/(?:서로|둘 다|양쪽이|양쪽 모두)\s+([가-힣]+(?: [가-힣]+)?)[을를]?\s*(누르|보내|하|신청하|추가하|동의하|수락하)면\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1].replace(/[을를]$/, "");
  const did = `${josa(what, "을", "를")} ${m[2] === "누르" ? "누름" : m[2] === "보내" ? "보냄" : m[2].replace(/하$/, "함")}`;
  const act = m[3].trim();
  return { axis: "경계값", note: `서로 ${what}`, ask: `서로 ${josa(what, "이", "가")} 된 뒤 한쪽이 취소하면`, points: [
    { label: "한쪽만", value: `나만 ${did}`, applies: false, expected: `다음이 일어나지 않는다: ${act}` },
    { label: "서로", value: `상대가 먼저 ${did}, 그다음 나도 ${did}`, applies: true, expected: `두 사람 화면에서 모두 일어난다: ${act}` },
    { label: "거의 동시에", value: `두 사람이 거의 동시에 ${did}`, applies: true, expected: "한 번만 일어난다. 둘로 나뉘어 생기지 않는다" },
    { label: "하나가 먼저 취소", value: `내가 ${did}, 취소함, 그다음 상대가 ${did}`, applies: false, expected: `다음이 일어나지 않는다: ${act}` },
  ] };
}

/** "마지막 접속이 1시간 이내면": 0시간과 2시간이 아니라 59분과 61분으로 확인해야 어긋난 것을 찾는다 */
function withinOne(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[이가]\s+1\s*(시간|분|일)\s*(이내|안)(?:이면|에 있으면|면)\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, unit, , rest] = m;
  const act = rest.trim();
  const [before, same, after] = unit === "시간" ? ["59분", "60분", "61분"] : unit === "분" ? ["59초", "60초", "61초"] : ["23시간 59분", "24시간", "24시간 1분"];
  const yes = `조건에 해당한다: ${act}`;
  const no = `조건에 해당하지 않아 다음이 일어나지 않는다: ${act}`;
  return { axis: "경계값", note: `1${unit} 이내`, points: [
    { label: `${before} 전`, value: `${josa(what, "이", "가")} ${before} 전`, applies: true, expected: yes },
    { label: `${same} 전`, value: `${josa(what, "이", "가")} ${same} 전`, applies: true, expected: yes },
    { label: `${after} 전`, value: `${josa(what, "이", "가")} ${after} 전`, applies: false, expected: no },
    { label: "화면을 켜 둔 채 지남", value: `${before} 전일 때 화면을 열고 2분 기다림`.replace(/2분/, unit === "분" ? "2초" : "2분"), applies: false, open: true, expected: "켜 둔 화면에서도 바뀌는지, 다시 열어야 바뀌는지 기록해 PM에게 확인한다" },
  ] };
}

/** "차단한 상대에게는 내 프로필이 보이지 않는다" */
function hiddenFromBlocked(text: string): Situations | undefined {
  const m = text.match(/차단(?:한|된)\s*([가-힣]+)(?:에게는?|한테는?|에게서는?)\s+([가-힣]+(?: [가-힣]+)?)[이가은는]\s*(?:보이지 않|안 보|노출되지 않|표시되지 않)/);
  if (!m || /"/.test(text)) return undefined;
  const [, who, what] = m;
  return { axis: "경계값", note: `차단한 ${who}`, ask: "차단하기 전에 나눈 대화와 기록은", points: [
    { label: "목록에서", value: `차단한 ${josa(who, "이", "가")} 목록과 검색을 봄`, applies: true, expected: `${josa(what, "이", "가")} 나오지 않는다` },
    { label: "주소로 바로", value: `차단하기 전에 받은 링크를 ${josa(who, "이", "가")} 엶`, applies: true, expected: `${josa(what, "이", "가")} 보이지 않는다. 차단당했다고 알려 주는지도 기록한다` },
    { label: "보고 있던 중", value: `${josa(who, "이", "가")} 보고 있는 동안 차단함`, applies: true, expected: "새로 고치거나 다시 들어오면 보이지 않는다" },
    { label: "차단을 풂", value: "차단을 풀고 다시 봄", applies: false, expected: `${josa(what, "이", "가")} 다시 보인다` },
    { label: "다른 사람", value: "차단하지 않은 사람이 봄", applies: false, expected: `${josa(what, "이", "가")} 그대로 보인다` },
  ] };
}

/** "프로필 사진은 심사를 통과해야 공개된다" */
function afterReview(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[은는]\s+(?:[가-힣]+의? )?(심사|검수|승인|검토|인증)[를을]?\s*(?:통과|받|완료|거쳐)[가-힣]*\s*(?:야|만|뒤에|후에)?\s*(?:만\s*)?(공개|게시|노출|표시|판매|등록)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, gate, show] = m;
  return { axis: "경계값", note: `${gate} 전후`, ask: `${gate}에서 떨어지면 이유를 알려 주는지, 다시 올릴 수 있는지에 따라`, points: [
    { label: `${gate} 전`, value: `${josa(what, "을", "를")} 올리고 ${gate}를 기다림`.replace(/(심사|검수)를/, "$1를").replace(/승인를/, "승인을").replace(/인증를/, "인증을"), applies: false, expected: `남에게는 보이지 않고, 올린 사람은 ${gate} 중인 것을 알 수 있다` },
    { label: "통과", value: `${gate} 통과`, applies: true, expected: `${show}된다` },
    { label: "떨어짐", value: `${gate}에서 떨어짐`, applies: false, expected: `${show}되지 않고, 이유와 다음에 할 일을 알 수 있다` },
    { label: "통과한 뒤 바꿈", value: `통과한 ${josa(what, "을", "를")} 다른 것으로 바꿈`, applies: false, expected: `새것은 다시 ${josa(gate, "을", "를")} 거친다. 그동안 무엇이 보이는지 기록한다` },
  ] };
}

/** "누가 보냈는지는 유료 회원만 볼 수 있다" */
function paidOnly(text: string): Situations | undefined {
  const m = text.match(/(유료|프리미엄|구독|정기 ?구독|멤버십|VIP|플러스)\s*(회원|사용자|고객|가입자|이용자)만\s+([^."]*?)(?:볼|쓸|이용할|사용할|받을|들을|할)\s*수 있/i);
  if (!m || /"/.test(text)) return undefined;
  const who = `${m[1]} ${m[2]}`;
  return { axis: "경계값", note: `${who}만`, ask: `${josa(who, "이", "가")} 아닌 사람에게 가려서 보여 줄지, 아예 숨길지에 따라`, points: [
    { label: who, value: `${josa(who, "으로", "로")} 로그인`, applies: true, expected: "된다" },
    { label: "무료", value: "무료 회원으로 로그인", applies: false, expected: "되지 않고 가입 안내가 나온다. 흐리게 가린 내용이 화면이나 응답에 그대로 들어 있지 않다" },
    { label: "방금 가입", value: "화면을 연 채 결제를 마침", applies: true, expected: "다시 로그인하지 않아도 된다" },
    { label: "해지했지만 기간이 남음", value: "해지한 뒤 이용 기간이 하루 남음", applies: true, expected: "남은 기간까지는 된다" },
    { label: "기간이 끝남", value: "이용 기간이 끝난 다음 날", applies: false, expected: "더는 되지 않는다" },
  ] };
}

/** "하루에 최대 200만 원까지 보낼 수 있다": 한 번에 보내는 금액이 아니라 그날 합계로 확인한다 */
function sumPerDay(text: string): Situations | undefined {
  const m = text.match(/(하루|한 달|일주일)에?\s+(?:최대 |총 |모두 |합쳐서? )*([\d,]+)\s*(만|천)?\s*원까지(?:만)?\s*([가-힣]+)\s*수 있/);
  if (!m || /"/.test(text) || /(한 번에|1회|건당)/.test(text)) return undefined;
  const [, span, num, unit, verb] = m;
  const max = Number(num.replaceAll(",", "")) * (unit === "만" ? 10000 : unit === "천" ? 1000 : 1);
  const won = (n: number) => `${n.toLocaleString("en-US")}원`;
  const used = Math.floor((max * 3) / 4);
  const next = span === "하루" ? "다음 날 00:00" : span === "한 달" ? "다음 달 1일 00:00" : "다음 주가 시작된 때";
  return { axis: "경계값", note: `${span} 합계 ${won(max)}`, ask: `${span} 남은 한도보다 큰 금액을 넣으면`, points: [
    { label: "한 번에 한도만큼", value: `처음으로 ${won(max)}`, applies: true, expected: `${verb} 수 있다` },
    { label: "나눠서 한도까지", value: `이미 ${won(used)}을 쓴 뒤 ${won(max - used)}`, applies: true, expected: `${verb} 수 있고, 남은 한도가 0원이 된다` },
    { label: "나눠서 1원 넘김", value: `이미 ${won(used)}을 쓴 뒤 ${won(max - used + 1)}`, applies: false, expected: "막히고, 더 쓸 수 있는 금액을 알 수 있다" },
    { label: "실패한 것", value: `${won(max)}을 넣었다가 실패한 뒤 다시 ${won(max)}`, applies: true, expected: "실패한 금액은 합계에 들어가지 않아 다시 할 수 있다" },
    { label: "한도가 새로 시작됨", value: `한도를 다 쓰고 ${next}`, applies: true, expected: "합계가 0원부터 다시 시작된다" },
  ] };
}

/** "잔액이 부족하면 연결된 계좌에서 만 원 단위로 충전한다" */
function chargeUnit(text: string): Situations | undefined {
  const m = text.match(/(?:부족|모자라)[가-힣]*면\s+[^."]*?([\d,]*)\s*(만|천)?\s*원 단위로\s*(충전|이체|출금)/);
  if (!m || /"/.test(text) || !(m[1] || m[2])) return undefined;
  const unit = (Number(m[1].replaceAll(",", "")) || 1) * (m[2] === "만" ? 10000 : m[2] === "천" ? 1000 : 1);
  if (unit < 10) return undefined;
  const act = m[3];
  const won = (n: number) => `${n.toLocaleString("en-US")}원`;
  return { axis: "경계값", note: `${won(unit)} 단위`, ask: `연결된 곳에도 돈이 모자라 ${act}하지 못하면`, points: [
    { label: "딱 맞음", value: "잔액이 필요한 금액과 같음", applies: false, expected: `${act}하지 않고 잔액이 0원이 된다` },
    { label: "1원 부족", value: "1원 부족", applies: true, expected: `${josa(won(unit), "을", "를")} ${act}한다. 쓰고 남은 ${won(unit - 1)}은 잔액에 남는다` },
    { label: "단위만큼 부족", value: `${won(unit)} 부족`, applies: true, expected: `${josa(won(unit), "을", "를")} ${act}하고 잔액은 0원이 된다` },
    { label: "단위보다 1원 더 부족", value: `${won(unit + 1)} 부족`, applies: true, expected: `${josa(won(unit * 2), "을", "를")} ${act}한다` },
    { label: `${act} 뒤 실패`, value: `${act}은 됐지만 그다음 처리가 실패함`, applies: true, expected: `${act}한 돈이 잔액에 그대로 남고, 두 번 ${act}되지 않는다` },
  ] };
}

/** "같은 사람에게 같은 금액을 1분 안에 다시 보내면 한 번 더 묻는다" */
function sameAgain(text: string): Situations | undefined {
  const m = text.match(/같은\s+([가-힣]+)(?:에게|한테|으로|에서|로)\s+같은\s+([가-힣]+)[을를]\s+(\d+)\s*(초|분|시간)\s*(?:안에|이내에?)\s*(?:다시|또)\s+[가-힣]+면\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const [, who, what, num, unit, rest] = m;
  const small = { 초: "초", 분: "초", 시간: "분" }[unit]!;
  const size = Number(num) * (unit === "초" ? 1 : 60);
  const act = rest.trim();
  const yes = `다음이 일어난다: ${act}`;
  const no = `다음이 일어나지 않는다: ${act}`;
  return { axis: "경계값", note: `같은 ${who}, 같은 ${what}, ${num}${unit}`, points: [
    { label: "시간 안", value: `둘 다 같고 ${size - 1}${small} 뒤`, applies: true, expected: yes },
    { label: "시간이 지남", value: `둘 다 같고 ${size + 1}${small} 뒤`, applies: false, expected: no },
    { label: `${what}만 다름`, value: `같은 ${who}, 다른 ${josa(what, "으로", "로")} 곧바로`, applies: false, expected: no },
    { label: `${who}만 다름`, value: `다른 ${who}, 같은 ${josa(what, "으로", "로")} 곧바로`, applies: false, expected: no },
    { label: "앞의 것이 실패함", value: "앞의 것이 실패한 뒤 곧바로 다시", applies: false, open: true, expected: "실패한 것도 앞의 것으로 치는지 기록해 PM에게 확인한다" },
  ] };
}

/** "24시간 안에 받지 않으면 돌려준다" */
function notTaken(text: string): Situations | undefined {
  const m = text.match(/(\d+)\s*(시간|일)\s*(?:안에|이내에?|동안)\s*(?:[가-힣 ]+[을를]\s+)?(받|수락하|보내)지 않으면\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const [, num, unit, verb, rest] = m;
  const n = Number(num);
  const did = { 받: "받음", 수락하: "수락함", 보내: "보냄" }[verb]!;
  const act = rest.trim();
  const before = unit === "시간" ? `${n - 1 ? `${n - 1}시간 ` : ""}59분` : `${n - 1 ? `${n - 1}일 ` : ""}23시간 59분`;
  return { axis: "경계값", note: `${n}${unit} 안에 ${did}`, ask: `${n}${unit}이 지난 뒤에 ${verb === "받" ? "받으려" : verb === "보내" ? "보내려" : "수락하려"} 하면`, points: [
    { label: "끝나기 직전", value: `${before} 뒤 ${did}`, applies: false, expected: `그대로 되고, ${n}${unit}이 지나도 다음이 일어나지 않는다: ${act}` },
    { label: "끝까지 안 함", value: `${n}${unit}이 지날 때까지 그대로 둠`, applies: true, expected: `다음이 한 번만 일어난다: ${act}` },
    { label: "늦게 함", value: `${n}${unit} 1분 뒤 ${did}`, applies: true, expected: "되지 않고, 이미 끝났다는 것을 알 수 있다" },
    { label: "화면을 켜 둔 채 지남", value: `끝나기 전에 화면을 열어 두고 ${n}${unit}이 지난 뒤 ${did}`, applies: true, expected: "되지 않는다. 두 가지가 함께 일어나지 않는다" },
  ] };
}

/** "송금 내역은 최근 3개월을 먼저 보여 준다" */
function recentFirst(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[은는]\s+최근\s*(\d+)\s*(개월|일|주|년)(?:치)?[을를]?\s*(?:먼저|기본으로|처음에)\s*(?:보여|표시|나온|조회)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, num, unit] = m;
  const span = `${num}${unit}`;
  return { axis: "경계값", note: `최근 ${span}`, ask: `최근 ${span} 안에 ${josa(what, "이", "가")} 하나도 없으면`, points: [
    { label: "가장 오래된 날", value: `꼭 ${span} 전 ${what}`, applies: true, expected: "처음 화면에 나온다" },
    { label: "하루 더 오래됨", value: `${span}보다 하루 더 지난 ${what}`, applies: false, expected: "처음에는 나오지 않고, 기간을 넓히면 나온다" },
    { label: "방금 한 것", value: `방금 생긴 ${what}`, applies: true, expected: "맨 앞에 나온다" },
    { label: "오래된 것만 있음", value: `${span}보다 오래된 ${what}만 있음`, applies: false, expected: "없다고만 하지 않고, 더 오래된 것을 볼 방법이 보인다" },
  ] };
}

/** "자주 보내는 사람을 맨 위에 고정할 수 있다" */
function pinTop(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[을를]\s+(맨 위|상단|맨 앞|위쪽)에\s+고정할 수 있/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, where] = m;
  return { axis: "경계값", note: `${where}에 고정`, ask: `고정한 ${josa(what, "이", "가")} 여럿일 때 순서와 고정할 수 있는 수를 넘으면`, points: [
    { label: "하나 고정", value: `맨 아래 ${josa(what, "을", "를")} 고정함`, applies: true, expected: `${where}에 나오고, 나머지 순서는 그대로다` },
    { label: "둘 고정", value: "하나를 고정한 뒤 다른 하나를 더 고정함", applies: true, expected: "둘 다 고정하지 않은 것보다 위에 나온다. 둘 사이의 순서도 기록한다" },
    { label: "고정을 풂", value: "고정을 풂", applies: false, expected: "원래 순서의 자리로 돌아간다" },
    { label: "새것이 생김", value: "고정한 뒤 다른 것이 새로 생김", applies: true, expected: "고정한 것이 새것보다 위에 있다" },
    { label: "다시 켬", value: "앱을 껐다 켬", applies: true, expected: "고정한 것이 그대로다" },
  ] };
}

/** "기다리면 무료 작품은 23시간마다 한 회차를 무료로 볼 수 있다" */
function everyHoursFree(text: string): Situations | undefined {
  const m = text.match(/(\d+)\s*(시간|분)마다\s+(?:(한|두|세|\d+)\s*)(회차|번|개|장|편|회|판)[을를씩]*\s*(?:무료로|공짜로|새로)?\s*(볼|받을|할|쓸|이용할|충전)/);
  if (!m || /"/.test(text)) return undefined;
  const [, num, unit, count, thing] = m;
  const n = Number(num);
  if (n < 2) return undefined;
  const just = unit === "시간" ? `${n - 1}시간 59분` : `${n - 1}분 59초`;
  const one = `${count}${/\d/.test(count) ? "" : " "}${thing}`;
  return { axis: "경계값", note: `${n}${unit}마다 ${one}`, ask: `${n * 2}${unit} 동안 쓰지 않으면 두 번치가 쌓이는지에 따라`, points: [
    { label: "아직 이름", value: `쓴 지 ${just}`, applies: false, expected: "아직 되지 않고, 얼마나 남았는지 알 수 있다" },
    { label: "때가 됨", value: `쓴 지 ${n}${unit}`, applies: true, expected: `다시 ${one}만큼 된다` },
    { label: "곧바로 한 번 더", value: "방금 쓴 뒤 곧바로 한 번 더", applies: false, expected: `되지 않고, 다시 ${n}${unit}을 센다` },
    { label: "오래 쓰지 않음", value: `${n * 2}${unit} 동안 쓰지 않음`, applies: true, open: true, expected: "한 번치만 되는지, 쌓여서 두 번치가 되는지 기록해 PM에게 확인한다" },
    { label: "기기 시계를 앞으로 돌림", value: `쓰자마자 기기 시계를 ${n}${unit} 앞으로 돌림`, applies: false, expected: "되지 않는다. 서버 시각으로 센다" },
  ] };
}

/** "대여한 회차는 3일 동안 볼 수 있다": 2일·3일·4일이 아니라 끝나는 순간 앞뒤와 보고 있던 때 */
function rental(text: string): Situations | undefined {
  const m = text.match(/(대여|구매|결제|충전|구독)한\s+([가-힣]+)[은는]\s+(\d+)\s*(일|시간)\s*(?:동안|간)(?:만)?\s+([가-힣]+)\s*수 있/);
  if (!m || /"/.test(text)) return undefined;
  const [, how, what, num, unit, verb] = m;
  const n = Number(num);
  const just = unit === "일" ? `${n - 1 ? `${n - 1}일 ` : ""}23시간 59분` : `${n - 1 ? `${n - 1}시간 ` : ""}59분`;
  return { axis: "경계값", note: `${how} 뒤 ${n}${unit}`, ask: `${n}${unit}을 ${how}한 때부터 세는지 처음 연 때부터 세는지에 따라`, points: [
    { label: "끝나기 직전", value: `${how}한 지 ${just}`, applies: true, expected: `${verb} 수 있고, 남은 시간이 보인다` },
    { label: "끝난 직후", value: `${how}한 지 ${n}${unit} 1분`, applies: false, expected: `${verb} 수 없고, 기간이 끝났다는 것과 다시 ${how}하는 방법을 알 수 있다` },
    { label: "쓰고 있을 때 끝남", value: `끝나기 1분 전에 ${josa(what, "을", "를")} 열고 2분 기다림`, applies: false, open: true, expected: "보던 것까지는 되는지, 곧바로 막히는지 기록해 PM에게 확인한다" },
    { label: `기간 안에 다시 ${how}`, value: `기간이 남은 ${josa(what, "을", "를")} 다시 ${how}하려 함`, applies: true, expected: "돈이 두 번 빠지지 않거나, 기간이 늘어난다는 것을 먼저 알 수 있다" },
    { label: "내려받아 둠", value: `내려받은 뒤 인터넷을 끊고 ${n}${unit}이 지남`, applies: false, expected: `인터넷이 없어도 더는 ${verb} 수 없다` },
  ] };
}

/** "이어보기를 누르면 마지막으로 본 곳부터 보여 준다" */
function resumeAt(text: string): Situations | undefined {
  const m = text.match(/마지막(?:으로|에)\s*(본|읽은|들은|재생한|멈춘|푼)\s*(곳|위치|부분|지점|장면|쪽|페이지|문제|데)(?:에서)?부터/);
  if (!m || /"/.test(text)) return undefined;
  const [, did, where] = m;
  return { axis: "경계값", note: `마지막으로 ${did} ${where}`, ask: `두 기기에서 ${did} ${josa(where, "이", "가")} 다르면`, points: [
    { label: "중간에서 나감", value: "절반쯤에서 나갔다가 이어서 엶", applies: true, expected: `나갔던 ${where}부터 나온다` },
    { label: "앱이 강제로 꺼짐", value: "절반쯤에서 앱을 강제로 끈 뒤 이어서 엶", applies: true, expected: `처음이 아니라 끄기 직전의 ${where}부터 나온다` },
    { label: "끝까지 감", value: "끝까지 간 뒤 이어서 엶", applies: true, open: true, expected: "처음부터인지, 다음 것으로 가는지 기록해 PM에게 확인한다" },
    { label: "한 번도 안 봄", value: "처음 여는 것", applies: false, expected: "맨 처음부터 나온다. 이어서 여는 버튼이 없거나 처음부터라고 알 수 있다" },
    { label: "다른 기기", value: "한 기기에서 절반까지 간 뒤 다른 기기에서 엶", applies: true, expected: `먼저 쓰던 기기의 ${where}부터 나온다` },
  ] };
}

/** "회차를 끝까지 보면 다음 회차로 넘어간다": 마지막이거나 다음 것을 볼 수 없는 때가 빠지기 쉽다 */
function goNext(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[을를이가]\s*(?:끝까지\s*(?:보|읽|들|재생하)|다\s*(?:보|읽|들)|끝나)면\s+(?:자동으로\s*|바로\s*)?다음\s*([가-힣]+?)(?:으로|로|[을를이가])\s*(?:자동으로\s*)?(?:넘어|이동|재생|시작|나온|보여)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  const next = `다음 ${m[2]}`;
  return { axis: "경계값", note: `${what} 끝`, ask: `${josa(next, "이", "가")} 유료이거나 아직 나오지 않았으면`, points: [
    { label: "끝까지 감", value: `${josa(what, "을", "를")} 끝까지 감`, applies: true, expected: `${josa(next, "으로", "로")} 한 번만 넘어간다. 하나를 건너뛰지 않는다` },
    { label: "마지막 것", value: `마지막 ${josa(what, "을", "를")} 끝까지 감`, applies: false, expected: "넘어가지 않고, 마지막이라는 것을 알 수 있다" },
    { label: "다음 것이 유료", value: `${josa(next, "이", "가")} 사지 않은 유료일 때 끝까지 감`, applies: false, expected: "묻지 않고 돈이 빠지지 않는다" },
    { label: "넘어가는 도중 나감", value: "넘어가기 직전에 뒤로 가기", applies: false, expected: `${josa(next, "으로", "로")} 넘어가지 않는다` },
  ] };
}

/** "19세 이상 작품은 성인 인증을 해야 볼 수 있다": 나이는 작품의 등급이고, 갈리는 것은 인증 여부다 */
function adultOnly(text: string): Situations | undefined {
  const m = text.match(/(\d+)세\s*(?:이상|이용가)?\s*([가-힣]+)[은는]\s+(성인 인증|본인 인증|나이 확인|연령 확인)[을를]?\s*(?:해야|받아야|거쳐야|마쳐야|한 뒤|한 사람만)/);
  if (!m || /"/.test(text)) return undefined;
  const [, age, what, gate] = m;
  return { axis: "경계값", note: `${gate}`, ask: `${gate} 결과가 ${age}세 미만이면`, points: [
    { label: "인증 안 함", value: `${gate} 전`, applies: false, expected: `내용이 보이지 않고 ${gate} 화면으로 간다. 목록의 그림도 가려져 있다` },
    { label: "생일 전날", value: `만 ${age}세가 되기 하루 전인 사람이 ${gate}`, applies: false, expected: "볼 수 없다" },
    { label: "생일 당일", value: `오늘 만 ${age}세가 된 사람이 ${gate}`, applies: true, open: true, expected: `만 나이로 세는지, 그해 1월 1일부터 되는지 기록해 PM에게 확인한다` },
    { label: "주소로 바로", value: `${gate} 전에 ${what} 주소를 바로 엶`, applies: false, expected: "내용이 보이지 않는다" },
    { label: "로그아웃", value: `${gate}한 뒤 로그아웃하고 다시 엶`, applies: false, expected: "다른 사람이 같은 기기에서 볼 수 없다" },
  ] };
}

/** "댓글은 좋아요가 많은 순으로 3개를 먼저 보여 준다" */
function topFew(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[은는]\s+([가-힣]+)[이가]\s*(많은|높은|적은|낮은|가까운)\s*순(?:으로|서로|서대로)\s+(\d+)\s*(개|건|명|곡|편|곳)[을를만]?\s*(?:먼저|위에|맨 위에)?\s*(?:보여|표시|나온|노출)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, by, how, num, unit] = m;
  const n = Number(num);
  if (n < 2) return undefined;
  return { axis: "경계값", note: `${how} 순 ${n}${unit}`, ask: `${josa(by, "이", "가")} 같은 것이 ${n}번째와 ${n + 1}번째에 걸리면`, points: [
    { label: "더 적을 때", value: `${josa(what, "이", "가")} ${n - 1}${unit}`, applies: true, expected: `${n - 1}${josa(unit, "이", "가")} 모두 나오고 빈 자리가 남지 않는다` },
    { label: "하나 더 있을 때", value: `${josa(what, "이", "가")} ${n + 1}${unit}`, applies: true, expected: `${josa(by, "이", "가")} ${how} ${n}${unit}만 나오고, 나머지는 더 보기에 있다` },
    { label: "경계에서 같음", value: `${n}번째와 ${n + 1}번째의 ${josa(by, "이", "가")} 같음`, applies: true, expected: `새로 고쳐도 같은 ${n}${josa(unit, "이", "가")} 나온다` },
    { label: "모두 0", value: `모든 ${what}의 ${josa(by, "이", "가")} 0`, applies: true, open: true, expected: `${n}${josa(unit, "을", "를")} 어떤 순서로 고르는지 기록해 PM에게 확인한다` },
    { label: "하나가 지워짐", value: `나와 있는 ${what} 하나를 지움`, applies: true, expected: `다음 순서의 것이 올라와 ${n}${josa(unit, "을", "를")} 채운다` },
  ] };
}

/** "미리보기 회차는 공개일이 되면 무료로 바뀐다": 먼저 산 사람이 빠지기 쉽다 */
function turnsFree(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[은는]\s+(공개일|출시일|오픈일|개봉일)[이에]\s*(?:되면\s*)?(?:무료로|무료가|공개로|공개)\s*(?:바뀐|바뀌|전환|된|풀린)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, day] = m;
  return { axis: "경계값", note: day, ask: `${day} 전에 돈을 내고 산 사람에게는`, points: [
    { label: "전날 끝", value: `${day} 전날 23:59`, applies: false, expected: "아직 유료다" },
    { label: "당일 시작", value: `${day} 00:00`, applies: true, expected: "돈을 내지 않아도 된다" },
    { label: "이미 산 사람", value: `${day} 하루 전에 산 ${what}`, applies: true, expected: `${josa(day, "이", "가")} 지나도 산 기록이 남고 그대로 볼 수 있다` },
    { label: "결제 도중에 바뀜", value: `전날 23:59에 결제 화면을 열고 ${day} 00:01에 결제`, applies: false, expected: "돈이 빠지지 않고, 무료로 바뀌었다는 것을 알 수 있다" },
  ] };
}

/** "종료 버튼은 2초 동안 길게 눌러야 한다": 2초는 끝나는 때가 아니라 채워야 하는 때다 */
function longPress(text: string): Situations | undefined {
  const m = text.match(/(\d+(?:\.\d+)?)\s*초\s*(?:동안|간|이상)?\s*(?:길게\s*|꾹\s*|계속\s*)?(?:눌러야|누르고 있어야|누르면|누르고 있으면)/);
  if (!m || /"/.test(text) || !/(동안|간|이상|길게|꾹|있)/.test(m[0])) return undefined;
  const n = Number(m[1]);
  const t = (x: number) => `${Math.round(x * 10) / 10}초`;
  return { axis: "경계값", note: `${t(n)} 누름`, points: [
    { label: "짧게 누름", value: `${t(n - 0.5)} 누르고 뗌`, applies: false, expected: "일어나지 않고, 더 길게 눌러야 한다는 것을 알 수 있다" },
    { label: "꼭 채움", value: `${t(n)} 누름`, applies: true, expected: "일어난다" },
    { label: "더 오래 누름", value: `${t(n + 3)} 누름`, applies: true, expected: "한 번만 일어난다" },
    { label: "나눠 누름", value: `${t(n / 2)}씩 두 번 누름`, applies: false, expected: "일어나지 않는다. 누른 시간을 더하지 않는다" },
    { label: "누르다가 벗어남", value: "누른 채 손가락을 버튼 밖으로 옮김", applies: false, expected: "일어나지 않는다" },
  ] };
}

/** "100m보다 짧은 기록은 저장하지 않는다": "이하"가 아니므로 꼭 100m는 해당하지 않는다 */
function shorterThan(text: string): Situations | undefined {
  const m = text.match(/(\d[\d,]*)\s*(km|m|cm|kg|g|원|초|분|시간|일|자|명|개|점|MB)\s*보다\s*(짧은|작은|적은|낮은|가벼운|긴|큰|많은|높은|무거운)\s*([가-힣]+)[은는을를이가]\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const [, num, unit, how, what, rest] = m;
  const n = Number(num.replaceAll(",", ""));
  const under = /(짧|작|적|낮|가벼)/.test(how);
  const v = (x: number) => `${x.toLocaleString("en-US")}${unit}`;
  const act = rest.trim();
  const yes = `해당한다: ${act}`;
  const no = `해당하지 않아 다음이 일어나지 않는다: ${act}`;
  return { axis: "경계값", note: `${v(n)}보다 ${how}`, points: [
    { label: "바로 아래", value: `${v(n - 1)} ${what}`, applies: under, expected: under ? yes : no },
    { label: "꼭 같음", value: `${v(n)} ${what}`, applies: false, expected: no },
    { label: "바로 위", value: `${v(n + 1)} ${what}`, applies: !under, expected: under ? no : yes },
  ] };
}

/** "심박수가 180을 넘으면 진동으로 경고한다": 단위가 없는 수 */
function plainOver(text: string): Situations | undefined {
  const m = text.match(/(심박수|맥박|점수|지수|농도|소음|수치|혈당|혈압|속도|조회수|평점)[이가]\s+(\d+)[을를]?\s*(넘으면|넘어가면|초과하면|이상이면|밑으로 내려가면|아래로 떨어지면|아래면|이하면|이하이면)\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, num, how, rest] = m;
  const n = Number(num);
  const up = /(넘|초과|이상)/.test(how);
  const at = /(이상|이하)/.test(how);
  const act = rest.trim();
  const yes = `다음이 일어난다: ${act}`;
  const no = `다음이 일어나지 않는다: ${act}`;
  return { axis: "경계값", note: `${what} ${n}`, ask: `${josa(what, "이", "가")} 계속 ${n}${/[136780]$/.test(num) ? "을" : "를"} ${up ? "넘어" : "밑돌아"} 있으면 몇 번 알리는지에 따라`, points: [
    { label: "바로 아래", value: `${what} ${n - 1}`, applies: !up, expected: up ? no : yes },
    { label: "꼭 같음", value: `${what} ${n}`, applies: at, expected: at ? yes : no },
    { label: "바로 위", value: `${what} ${n + 1}`, applies: up, expected: up ? yes : no },
    { label: "오르내림", value: `${josa(what, "이", "가")} ${n - 1}과 ${n + 1} 사이를 1분에 10번 오르내림`.replace(/(\d+)과/, (_, d) => `${d}${/[136780]$/.test(d) ? "과" : "와"}`), applies: true, open: true, expected: "그때마다 일어나는지, 한동안 한 번만 일어나는지 기록해 PM에게 확인한다" },
  ] };
}

/** "배터리가 5% 남으면 기록을 저장하고 끝낸다": 정확히 5%를 지나지 않고 건너뛸 수 있다 */
function batteryLeft(text: string): Situations | undefined {
  const m = text.match(/(배터리|저장 ?공간|용량|잔량)[이가]\s+(\d+)\s*%\s*(?:가\s*)?(?:만\s*)?(?:남으면|이하면|이하이면|아래면|아래로 떨어지면|밑으로 떨어지면|미만이면)\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, num, rest] = m;
  const n = Number(num);
  const under = /(미만|아래|밑)/.test(m[0]);
  const act = rest.trim();
  const from = under ? n : n + 1;
  return { axis: "경계값", note: `${what} ${n}%`, points: [
    { label: "아직", value: `${what} ${from}%`, applies: false, expected: `다음이 일어나지 않는다: ${act}` },
    { label: "다다름", value: `${what} ${from - 1}%`, applies: true, expected: `다음이 한 번 일어난다: ${act}` },
    { label: "건너뜀", value: `${josa(what, "이", "가")} ${from + 1}%에서 ${Math.max(1, from - 3)}%로 한 번에 떨어짐`, applies: true, expected: `${n}%를 지나지 않아도 다음이 일어난다: ${act}` },
    { label: "이미 낮을 때 시작", value: `${josa(what, "이", "가")} ${Math.max(1, from - 2)}%일 때 시작`, applies: true, open: true, expected: "시작을 막는지, 시작하자마자 끝나는지 기록해 PM에게 확인한다" },
    ...(what === "배터리" ? [{ label: "충전 중", value: `충전기를 꽂은 채 ${from - 1}%`, applies: true, open: true, expected: "충전 중에도 똑같이 일어나는지 기록해 PM에게 확인한다" }] : []),
  ] };
}

/** "페이스는 1km당 분과 초로 표시한다": 5분 59.6초를 반올림하면 5분 60초가 나오기 쉽다 */
function minSec(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[은는]\s+[^."]*?(시간과 분|시간, 분|분과 초|분, 초|분·초|시·분)(?:으로|로)\s*(?:나눠\s*|나누어\s*)?(?:표시|보여|나온|적)/);
  if (!m || /"/.test(text)) return undefined;
  const [big, small] = /^시/.test(m[2]) ? ["시간", "분"] : ["분", "초"];
  const what = m[1];
  return { axis: "경계값", note: `${big}과 ${small}`, points: [
    { label: "한 자리 " + small, value: `6${big} 5${small}`, applies: true, expected: `5${josa(small, "이", "가")} 50${josa(small, "으로", "로")} 읽히지 않게 나온다` },
    { label: "올림으로 60이 됨", value: `5${big} 59.6${small}`, applies: true, expected: `5${big} 60${josa(small, "이", "가")} 아니라 5${big} 59${small}나 6${big} 0${josa(small, "으로", "로")} 나온다`.replace(/분나/, "분이나") },
    { label: `꼭 1${big}`, value: `1${big} 0${small}`, applies: true, expected: `60${josa(small, "이", "가")} 아니라 1${big} 0${josa(small, "으로", "로")} 나온다` },
    { label: "값을 셀 수 없음", value: `${josa(what, "을", "를")} 셀 기록이 아직 0`, applies: false, expected: "0으로 나눈 이상한 수나 NaN, Infinity가 나오지 않는다" },
  ] };
}

/** "일주일 연속으로 달리면 연속 기록이 7일이 된다" */
function streak(text: string): Situations | undefined {
  const m = text.match(/(일주일|(\d+)일)\s*(?:동안\s*|내내\s*)?(?:연속(?:으로|해서)?|매일|빠짐없이|잇달아)\s*([가-힣]+(?: [가-힣]+)?)면\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const n = m[2] ? Number(m[2]) : 7;
  if (n < 2) return undefined;
  const act = m[4].trim();
  return { axis: "경계값", note: `${n}일 연속`, ask: "하루를 빠뜨리면 처음부터 다시 세는지에 따라", points: [
    { label: "하루 모자람", value: `${n - 1}일 연속`, applies: false, expected: `아직 다음이 일어나지 않는다: ${act}` },
    { label: "채움", value: `${n}일 연속`, applies: true, expected: `다음이 일어난다: ${act}` },
    { label: "중간에 끊김", value: `${n - 1}일을 하고 하루 쉰 뒤 하루 더 함`, applies: false, expected: `${n}일을 했어도 연속이 아니므로 다음이 일어나지 않는다: ${act}` },
    { label: "하루에 두 번", value: `${n - 1}일째에 두 번 함`, applies: false, expected: "하루로 센다" },
    { label: "자정을 넘김", value: "23:50에 시작해 다음 날 00:10에 끝남", applies: true, open: true, expected: "어느 날로 세는지, 이틀로 세는지 기록해 PM에게 확인한다" },
    { label: "시간대가 바뀜", value: "외국에 나가 날짜가 하루 달라짐", applies: true, open: true, expected: "연속이 끊기는지 기록해 PM에게 확인한다" },
  ] };
}

/** "1km를 달릴 때마다 음성으로 알려 준다" */
function everyDistance(text: string): Situations | undefined {
  const m = text.match(/(\d+)\s*(km|m|걸음|층|쪽|페이지|장)[을를]?\s*(달릴|걸을|갈|이동할|움직일|오를|읽을|넘길|찍을)\s*때마다\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const [, num, unit, , rest] = m;
  const n = Number(num);
  const just = unit === "km" ? `${(n * 1000 - 1).toLocaleString("en-US")}m` : `${n - 1}${unit}`;
  const act = rest.trim();
  return { axis: "경계값", note: `${n}${unit}마다`, points: [
    ...(unit !== "km" && n < 2 ? [] : [{ label: "바로 전", value: just, applies: false, expected: `아직 일어나지 않는다: ${act}` }]),
    { label: "첫 번째", value: `${n}${unit}`, applies: true, expected: `한 번 일어난다: ${act}` },
    { label: "두 번째", value: `${n * 2}${unit}`, applies: true, expected: `한 번 더 일어나 모두 두 번이다: ${act}` },
    { label: "멈췄다가 이어서", value: `절반에서 멈췄다가 이어서 ${n}${unit}`, applies: true, expected: "멈춘 동안의 것은 더하지 않고, 앞의 절반은 버리지 않는다" },
    { label: "한꺼번에 건너뜀", value: `신호가 끊겼다가 한꺼번에 ${n * 3}${josa(unit, "으로", "로")} 늘어남`.replace("km으로", "km로").replace("m으로", "m로"), applies: true, open: true, expected: "밀린 만큼 여러 번 일어나는지, 마지막 한 번만 일어나는지 기록해 PM에게 확인한다" },
  ] };
}

/** "시계와 휴대폰에 같은 운동이 있으면 하나만 남긴다" */
function keepOne(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[와과]\s+([가-힣]+)에\s+(?:똑같은|같은|겹치는|중복된)\s+([가-힣]+)[이가]\s+(?:있으면|생기면|들어오면|올라오면)\s+(?:하나만|한쪽만|하나로)\s*(남|합|보)/);
  if (!m || /"/.test(text)) return undefined;
  const [, a, b, what] = m;
  return { axis: "경계값", note: `${a}·${b} 겹침`, ask: `${josa(what, "이", "가")} 조금 다르면 같은 것으로 보는 기준과 어느 쪽을 남기는지에 따라`, points: [
    { label: "완전히 같음", value: `${a}·${b} 양쪽에 시작과 끝이 같은 ${what}`, applies: true, expected: "하나만 남고, 합계에도 한 번만 들어간다" },
    { label: "조금 어긋남", value: `양쪽의 시작 시각이 30초 다른 ${what}`, applies: true, open: true, expected: "같은 것으로 보는지 기록해 PM에게 확인한다" },
    { label: "다른 것", value: `한 시간 간격으로 따로 한 ${what} 둘`, applies: false, expected: "둘 다 남는다" },
    { label: "늦게 도착함", value: `${b} 것이 먼저 저장되고 ${a} 것이 하루 뒤 들어옴`, applies: true, expected: "늦게 들어와도 하나만 남는다" },
    { label: "남긴 것을 지움", value: `남은 하나를 지우고 다시 연결함`, applies: false, expected: "지운 것이 다른 쪽에서 되살아나지 않는다" },
  ] };
}

/** "입력을 멈추고 1초가 지나면 자동으로 번역한다": 먼저 보낸 것의 답이 나중에 와서 덮는 일이 흔하다 */
function afterTyping(text: string): Situations | undefined {
  const m = text.match(/(?:입력|타자|타이핑|글쓰기)[을를이가]?\s*(?:멈추|멈춘|끝나|끝난|없|안 하)[가-힣]*\s*(?:뒤\s*|지\s*)?(\d+(?:\.\d+)?)\s*초(?:가|만|동안)?\s*(?:지나|뒤|후|되)[가-힣]*,?\s*(?:자동으로\s*)?([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const n = Number(m[1]);
  const act = m[2].trim();
  const t = (x: number) => `${Math.round(x * 10) / 10}초`;
  return { axis: "경계값", note: `입력을 멈추고 ${t(n)}`, points: [
    { label: "계속 입력", value: `${t(n * 0.8)} 간격으로 열 글자를 이어서 입력`, applies: false, expected: `입력하는 동안에는 일어나지 않는다: ${act}` },
    { label: "멈춤", value: `입력을 멈추고 ${t(n)} 기다림`, applies: true, expected: `한 번만 일어난다: ${act}` },
    { label: "답이 거꾸로 옴", value: "느린 인터넷에서 입력하고 멈춘 뒤, 답이 오기 전에 고쳐 씀", applies: true, expected: "마지막에 쓴 글의 결과만 남는다. 앞의 결과가 늦게 와서 덮지 않는다" },
    { label: "모두 지움", value: "글을 모두 지우고 기다림", applies: false, expected: "앞의 결과가 남아 있지 않고, 빈 글로 요청하지 않는다" },
  ] };
}

/** "화살표를 누르면 원문과 번역문의 언어가 서로 바뀐다" */
function swapTwo(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[와과]\s+([가-힣]+)(?:의\s+([가-힣]+))?[이가을를]\s*(?:서로\s*(?:바뀐|바뀌|바꾼|바꿀|맞바)|맞바뀐|맞바꾼)/);
  if (!m || /"/.test(text)) return undefined;
  const [, a, b, of] = m;
  const what = of ? `${josa(a, "과", "와")} ${b}의 ${of}` : `${josa(a, "과", "와")} ${b}`;
  return { axis: "경계값", note: `${what} 맞바꿈`, ask: "한쪽이 비어 있거나 '자동'처럼 정해지지 않은 값이면", points: [
    { label: "한 번 바꿈", value: `${josa(a, "과", "와")} ${josa(b, "이", "가")} 다를 때 한 번 바꿈`, applies: true, expected: `${josa(what, "이", "가")} 서로 바뀐다. 한쪽 값이 양쪽에 들어가지 않는다` },
    { label: "두 번 바꿈", value: "두 번 바꿈", applies: true, expected: "처음과 똑같아진다" },
    { label: "빠르게 여러 번", value: "1초 안에 다섯 번 바꿈", applies: true, expected: "한 번 바꾼 것과 같고, 화면에 보이는 것과 실제 값이 어긋나지 않는다" },
    { label: "한쪽이 빔", value: `${josa(b, "이", "가")} 비었을 때 바꿈`, applies: true, open: true, expected: "바꾸는지 막는지 기록해 PM에게 확인한다" },
  ] };
}

/** "원문 언어를 자동으로 감지한다" */
function autoDetect(text: string): Situations | undefined {
  const m = text.match(/([가-힣]*\s?(?:언어|국가|나라|지역|종류|형식|카드사|통신사|은행))[을를]\s+자동으로\s*(?:감지|인식|알아|구분|판별|찾)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1].trim();
  const lang = /언어/.test(what);
  return { axis: "경계값", note: `${what} 자동`, ask: `${josa(what, "을", "를")} 알아내지 못하면`, points: [
    { label: "뚜렷함", value: lang ? "한국어 두 문장" : `${josa(what, "이", "가")} 뚜렷한 입력`, applies: true, expected: `맞는 ${josa(what, "이", "가")} 표시된다` },
    { label: "너무 짧음", value: lang ? "두 언어에 다 있는 낱말 하나 (예: 'chat')" : "앞의 한두 글자만 입력", applies: true, open: true, expected: "무엇으로 정하는지 기록해 PM에게 확인한다" },
    { label: "섞임", value: lang ? "한국어와 영어가 반씩 섞인 글" : "두 가지가 섞인 입력", applies: true, open: true, expected: "어느 쪽으로 정하는지 기록해 PM에게 확인한다" },
    { label: "알 수 없음", value: "숫자와 기호만 입력", applies: false, expected: "아무것이나 정하지 않고, 직접 고를 수 있다" },
    { label: "직접 고른 뒤", value: `${josa(what, "을", "를")} 직접 고른 뒤 다른 것을 입력`, applies: false, expected: "직접 고른 것이 그대로다. 자동으로 되돌아가지 않는다" },
  ] };
}

/** "언어 파일을 내려받으면 인터넷 없이도 번역할 수 있다" */
function downloadedUse(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[을를]\s*(?:미리\s*)?(?:내려받|다운로드하|다운받|저장하)[가-힣]*(?:면|두면)\s+(?:인터넷|네트워크|데이터|통신)[이가을를]?\s*(?:없이도|없어도|끊겨도|연결 없이도)\s*([가-힣]+)\s*수 있/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, verb] = m;
  return { axis: "경계값", note: `${what} 받음`, ask: `${what}의 새 버전이 나오면`, points: [
    { label: "받은 뒤", value: `${josa(what, "을", "를")} 받고 비행기 모드`, applies: true, expected: `${verb} 수 있다` },
    { label: "앱을 새로 켬", value: `${josa(what, "을", "를")} 받고 비행기 모드에서 앱을 껐다 켬`, applies: true, expected: "로그인 화면이나 오류에 막히지 않는다" },
    { label: "받지 않음", value: `${josa(what, "을", "를")} 받지 않고 비행기 모드`, applies: false, expected: `${verb} 수 없고, 먼저 받아야 한다는 것을 알 수 있다` },
    { label: "받는 도중 끊김", value: "절반쯤 받았을 때 인터넷을 끊었다가 다시 연결", applies: true, expected: "이어서 받거나 다시 받는다. 덜 받은 것을 다 받았다고 하지 않는다" },
    { label: "저장 공간 부족", value: "저장 공간이 모자랄 때 받음", applies: false, expected: "받지 못한 이유와 필요한 공간을 알 수 있고, 덜 받은 파일이 남지 않는다" },
    { label: "지운 뒤", value: `받은 ${josa(what, "을", "를")} 지우고 비행기 모드`, applies: false, expected: `${verb} 수 없다` },
  ] };
}

/** "복사 버튼을 누르면 번역문이 클립보드에 복사된다" */
function copyIt(text: string): Situations | undefined {
  const m = text.match(/누르면\s+([가-힣]+(?: [가-힣]+)?)[이가을를은는]\s*(?:(?:클립보드|붙여넣기 판)[에로]\s*)?복사(?:된|되|한|할|해)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  // 계좌번호·주소·링크처럼 짧은 값은 빈칸이나 기호가 문제라 따로 본다
  if (!/(문|글|내용|답변|결과|메시지|코드|대화|메모|요약)$/.test(what)) return undefined;
  return { axis: "경계값", note: `${what} 복사`, ask: `복사할 ${josa(what, "이", "가")} 없을 때 버튼을 누르면`, points: [
    { label: "붙여 넣어 봄", value: `복사한 뒤 메모장에 붙여 넣음`, applies: true, expected: `화면의 ${josa(what, "과", "와")} 글자 하나 다르지 않다. 복사됐다는 것을 알 수 있다` },
    { label: "여러 줄", value: `줄바꿈·이모지·따옴표가 있는 ${what}`, applies: true, expected: "줄바꿈과 이모지가 그대로 붙는다" },
    { label: "아주 긴 글", value: `화면에 다 보이지 않는 긴 ${what}`, applies: true, expected: "보이지 않는 부분까지 모두 복사된다" },
    { label: "전에 복사한 것", value: "다른 글을 복사해 둔 뒤 누름", applies: true, expected: `붙여 넣으면 새로 복사한 ${josa(what, "이", "가")} 나온다` },
  ] };
}

/** "스피커를 누르면 번역문을 읽어 준다" */
function readAloud(text: string): Situations | undefined {
  const m = text.match(/누르면\s+([가-힣]+(?: [가-힣]+)?)[을를이가]\s*(?:소리 내어\s*|음성으로\s*|소리로\s*)?(?:읽어\s?준|읽어\s?주|들려\s?준|들려\s?주|읽는다)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${what} 읽어 주기`, ask: "휴대폰이 무음이거나 읽어 줄 수 없는 언어이면", points: [
    { label: "끝까지", value: `두 문장짜리 ${what}`, applies: true, expected: "첫 글자부터 끝까지 읽고 멈춘다" },
    { label: "읽는 중 다시 누름", value: "읽는 도중 다시 누름", applies: true, open: true, expected: "멈추는지 처음부터 다시 읽는지 기록해 PM에게 확인한다. 두 소리가 겹치지는 않는다" },
    { label: "내용이 바뀜", value: `읽는 도중 ${josa(what, "이", "가")} 바뀜`, applies: false, expected: "앞의 것을 계속 읽지 않는다" },
    { label: "화면을 나감", value: "읽는 도중 다른 화면으로 나감", applies: false, expected: "소리가 멈춘다" },
    { label: "읽을 것이 없음", value: `${josa(what, "이", "가")} 비었을 때 누름`, applies: false, expected: "버튼을 누를 수 없거나 아무 소리도 나지 않는다" },
  ] };
}

/** "회사 이름은 번역하지 않고 그대로 둔다" */
function leftAlone(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[은는]\s+(번역|변환|수정|교정|요약|가공)하지 않고\s*(?:원문\s*)?그대로\s*(?:둔|두|남|보여|쓴)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, act] = m;
  return { axis: "경계값", note: `${what} 그대로`, ask: `무엇이 ${what}인지 정하는 기준에 따라`, points: [
    { label: "문장 속", value: `문장 가운데 ${josa(what, "이", "가")} 있는 글`, applies: true, expected: `${josa(what, "은", "는")} 한 글자도 바뀌지 않고, 나머지는 ${act}된다` },
    { label: "보통 말과 같음", value: `보통 낱말과 똑같은 ${what} (예: 'Apple')`, applies: true, open: true, expected: "그대로 두는지 기록해 PM에게 확인한다" },
    { label: "여러 번 나옴", value: `같은 ${josa(what, "이", "가")} 세 번 나오는 글`, applies: true, expected: "세 번 모두 그대로다" },
    { label: "없음", value: `${josa(what, "이", "가")} 없는 글`, applies: false, expected: `전체가 ${act}된다` },
  ] };
}

/** "높임말로 번역을 켜고 끌 수 있다" */
function toggleKept(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[을를은는]\s+켜고\s*끌 수 있/);
  if (!m || /"/.test(text) || /(따로|각각|별로|마다)/.test(text)) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${what} 켜고 끔`, ask: `${josa(what, "이", "가")} 처음에 켜져 있는지 꺼져 있는지에 따라`, points: [
    { label: "켬", value: `${josa(what, "을", "를")} 켬`, applies: true, expected: "켜진 것이 화면에 보이고 곧바로 적용된다" },
    { label: "끔", value: `${josa(what, "을", "를")} 끔`, applies: false, expected: "꺼진 것이 화면에 보이고 더는 적용되지 않는다" },
    { label: "앱을 다시 켬", value: "켠 뒤 앱을 완전히 끄고 다시 켬", applies: true, expected: "켠 채로 남아 있다" },
    { label: "빠르게 여러 번", value: "1초 안에 다섯 번 누름", applies: true, expected: "켬으로 끝난다. 화면에 보이는 것과 실제 동작이 같다" },
    { label: "저장 실패", value: "인터넷을 끊고 누름", applies: false, open: true, expected: "켜진 것처럼 보였다가 되돌아가는지 기록해 PM에게 확인한다" },
  ] };
}

/** "할 일을 완료하면 목록 맨 아래로 내려간다" */
function doneMoves(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[을를이가]\s*(완료하|완료되|끝내|체크하|확인하|읽으)면\s+(?:목록(?:의)?\s*)?(맨 아래|맨 위|아래|위|뒤|완료 목록|완료 칸)(?:쪽)?(?:으로|로)\s*(?:내려|올라|이동|옮|넘어)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, , to] = m;
  return { axis: "경계값", note: `끝낸 ${what} → ${to}`, ask: "끝낸 것을 취소하면 원래 자리로 돌아오는지에 따라", points: [
    { label: "가운데 것", value: `가운데 있는 ${josa(what, "을", "를")} 끝냄`, applies: true, expected: `${josa(to, "으로", "로")} 가고, 나머지 순서는 그대로다` },
    { label: "여럿 끝냄", value: "셋을 차례로 끝냄", applies: true, open: true, expected: "끝낸 것끼리의 순서를 기록해 PM에게 확인한다" },
    { label: "취소", value: "끝낸 것을 다시 안 끝낸 것으로 되돌림", applies: false, expected: "끝낸 것들 사이에 남지 않는다" },
    { label: "빠르게 둘", value: "움직이는 도중 그 자리의 다음 것을 누름", applies: true, expected: "누르려던 것이 끝난다. 자리가 바뀌어 엉뚱한 것이 끝나지 않는다" },
    { label: "다시 켬", value: "앱을 껐다 켬", applies: true, expected: "끝낸 것이 그대로 그 자리에 있다" },
  ] };
}

/** "마감일이 지난 할 일은 빨간색으로 표시한다" */
function pastDue(text: string): Situations | undefined {
  const m = text.match(/(마감일|마감|기한|만료일|유통기한|예정일|납기)[이가]\s*(?:지난|넘은|지나간)\s*([가-힣]+(?: [가-힣]+)?)[은는]\s+([가-힣]+색)(?:으로|로)?/);
  if (!m || /"/.test(text)) return undefined;
  const [, day, what, color] = m;
  return { axis: "경계값", note: `${day} 앞뒤`, ask: `이미 끝낸 ${josa(what, "이", "가")} ${josa(day, "을", "를")} 지나면`, points: [
    { label: "어제까지", value: `${josa(day, "이", "가")} 어제`, applies: true, expected: `${color}으로 나온다` },
    { label: "오늘까지", value: `${josa(day, "이", "가")} 오늘`, applies: false, expected: `아직 지나지 않았으므로 ${color}이 아니다` },
    { label: "켜 둔 채 자정", value: `${josa(day, "이", "가")} 오늘인 것을 화면에 켜 둔 채 자정을 넘김`, applies: true, expected: `다시 열지 않아도 ${color}으로 바뀐다` },
    { label: `${day} 없음`, value: `${josa(day, "을", "를")} 정하지 않음`, applies: false, expected: `${color}이 아니다` },
    { label: "색을 구분하기 어려운 사람", value: "휴대폰을 흑백 화면으로 바꿈", applies: true, expected: "색이 아니어도 지났다는 것을 글자나 그림으로 알 수 있다" },
  ] };
}

/** "할 일을 왼쪽으로 밀면 삭제된다" */
function swipeAway(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[을를]\s*(왼쪽|오른쪽|옆)(?:으로|로)\s*(?:끝까지\s*)?(?:밀면|쓸면|넘기면|스와이프하면)\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, side, rest] = m;
  const act = rest.trim();
  const other = side === "왼쪽" ? "오른쪽" : side === "오른쪽" ? "왼쪽" : "반대쪽";
  return { axis: "경계값", note: `${side}으로 밀기`, ask: "밀기를 할 수 없는 사람이 같은 일을 하는 방법은", points: [
    { label: "끝까지 밂", value: `${josa(what, "을", "를")} ${side}으로 끝까지 밂`, applies: true, expected: `그 ${what} 하나에만 일어난다: ${act}` },
    { label: "조금 밀고 놓음", value: "조금 밀다가 놓음", applies: false, expected: "제자리로 돌아오고 아무 일도 일어나지 않는다" },
    { label: "밀다가 되돌림", value: "끝까지 밀었다가 손을 떼지 않고 되돌림", applies: false, expected: "아무 일도 일어나지 않는다" },
    { label: "반대로", value: `${other}으로 밂`, applies: false, expected: `다음이 일어나지 않는다: ${act}` },
    { label: "위아래로 넘기다가", value: "목록을 위아래로 빠르게 넘기며 비스듬히 움직임", applies: false, expected: "목록만 움직인다" },
  ] };
}

/** "삭제한 할 일은 5초 안에 되돌릴 수 있다" */
function undoWithin(text: string): Situations | undefined {
  const m = text.match(/(삭제|보관|전송|발송|이동|완료|취소)한\s*([가-힣]+(?: [가-힣]+)?)[은는을를]\s+(\d+)\s*(초|분)\s*(?:안에|이내에?|동안)\s*(?:다시\s*)?(?:되돌릴|복구할|취소할|살릴)\s*수 있/);
  if (!m || /"/.test(text)) return undefined;
  const [, act, what, num, unit] = m;
  const n = Number(num);
  if (n < 2) return undefined;
  return { axis: "경계값", note: `${act} 뒤 ${n}${unit}`, ask: `${n}${unit} 안에 앱을 끄거나 다른 화면으로 가면 되돌릴 수 있는지에 따라`, points: [
    { label: "끝나기 직전", value: `${act}하고 ${n - 1}${unit} 뒤 되돌림`, applies: true, expected: `되돌아온다. 자리와 내용이 ${act}하기 전과 같다` },
    { label: "지난 뒤", value: `${act}하고 ${n + 1}${unit} 뒤`, applies: false, expected: "되돌리는 버튼이 사라져 있다" },
    { label: "잇달아 둘", value: `2초 간격으로 둘을 ${act}하고 되돌림`, applies: true, open: true, expected: "둘 다 되돌아오는지, 마지막 것만인지 기록해 PM에게 확인한다" },
    { label: "두 번 누름", value: "되돌리기를 빠르게 두 번 누름", applies: true, expected: `${josa(what, "이", "가")} 하나만 되돌아온다. 둘로 늘지 않는다` },
    { label: "인터넷 없음", value: `인터넷을 끊고 ${act}한 뒤 되돌리고 다시 연결`, applies: true, expected: "다시 연결한 뒤에도 되돌린 그대로다" },
  ] };
}

/** "하위 할 일을 모두 완료하면 상위 할 일도 완료된다" */
function allChildren(text: string): Situations | undefined {
  const m = text.match(/하위\s*([가-힣]+(?: [가-힣]+)?)[을를이가]\s*(?:모두|전부|다)\s*(완료|체크|종료|승인|해결)(?:하|되)면\s+(?:상위|부모|위)\s*[가-힣 ]*?도?\s*(?:자동으로\s*)?\2/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, act] = m;
  return { axis: "경계값", note: `하위 모두 ${act}`, ask: `상위를 먼저 ${act}하면 남은 하위가 함께 ${act}되는지에 따라`, points: [
    { label: "하나 남음", value: `하위 셋 가운데 둘 ${act}`, applies: false, expected: `상위는 아직 ${act}되지 않는다` },
    { label: "모두", value: `하위 셋 모두 ${act}`, applies: true, expected: `상위도 ${act}된다` },
    { label: "하나를 취소", value: `모두 ${act}한 뒤 하위 하나를 취소`, applies: false, expected: `상위의 ${act}도 풀린다` },
    { label: "새로 더함", value: `모두 ${act}한 뒤 하위 ${josa(what, "을", "를")} 하나 더함`, applies: false, open: true, expected: `상위의 ${josa(act, "이", "가")} 풀리는지 기록해 PM에게 확인한다` },
    { label: "남은 것을 지움", value: `둘을 ${act}하고 남은 하나를 삭제`, applies: true, open: true, expected: `상위가 ${act}되는지 기록해 PM에게 확인한다` },
  ] };
}

/** "할 일을 끌어서 순서를 바꿀 수 있다" */
function dragOrder(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[을를의은는]\s*(?:순서를\s*)?(?:끌어서?|드래그(?:해서|하여|로)?|길게 눌러)\s*(?:옮겨\s*)?(?:순서를\s*)?(?:바꿀|변경할|옮길|정할|조정할)\s*수 있/);
  if (!m || /"/.test(text) || !/순서/.test(text)) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${what} 순서`, points: [
    { label: "맨 아래를 맨 위로", value: `맨 아래 ${josa(what, "을", "를")} 맨 위로 끎`, applies: true, expected: "맨 위로 가고, 나머지는 한 칸씩 밀린다" },
    { label: "화면 밖까지", value: `${josa(what, "이", "가")} 50개일 때 첫 번째를 화면 아래 끝까지 끎`, applies: true, expected: "목록이 따라 내려가 보이지 않던 자리에도 놓을 수 있다" },
    { label: "목록 밖에 놓음", value: "목록 밖에 놓음", applies: false, expected: "원래 자리로 돌아간다. 사라지지 않는다" },
    { label: "다시 켬", value: "순서를 바꾸고 앱을 껐다 켬", applies: true, expected: "바꾼 순서 그대로다" },
    { label: "걸러 본 상태", value: "일부만 걸러 본 상태에서 순서를 바꾸고 거르기를 풂", applies: true, open: true, expected: "안 보이던 것과의 순서가 어떻게 되는지 기록해 PM에게 확인한다" },
  ] };
}

/** "제목이 비어 있으면 저장하지 않는다" */
function blankTitle(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[이가]\s*(?:비어 있으면|비었으면|비면|없으면|빈칸이면)\s+(저장|등록|전송|발송|제출|추가)(?:하지 않|되지 않|할 수 없)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, act] = m;
  return { axis: "경계값", note: `빈 ${what}`, ask: `${josa(what, "이", "가")} 비었을 때 ${josa(act, "을", "를")} 누르면`, points: [
    { label: "비움", value: `${josa(what, "을", "를")} 비움`, applies: false, expected: `${act}되지 않고, ${josa(what, "을", "를")} 적어야 한다는 것을 알 수 있다` },
    { label: "공백만", value: `${what}에 빈칸 세 개와 줄바꿈만 넣음`, applies: false, expected: `비운 것과 똑같이 ${act}되지 않는다` },
    { label: "한 글자", value: `${what}에 한 글자`, applies: true, expected: `${act}된다` },
    { label: "나머지 내용", value: `다른 칸을 다 채우고 ${what}만 비움`, applies: false, expected: "적어 둔 다른 내용이 지워지지 않고 남아 있다" },
    { label: "있던 것을 비움", value: `이미 ${act}한 것의 ${josa(what, "을", "를")} 지우고 다시 ${act}`, applies: false, expected: `${act}되지 않고 원래 ${josa(what, "이", "가")} 남아 있다` },
  ] };
}

/** "다른 사람에게 할 일을 맡기면 그 사람에게 알림이 간다" */
function handOver(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[을를]\s*(맡기|배정하|할당하|넘기|지정하|초대하|공유하)면\s+(?:그 사람|받는 사람|상대|상대방|담당자|맡은 사람)(?:에게|한테)\s*(?:만\s*)?(알림|메일|문자|메시지)[이가을를]\s*(?:간|가|보|전|도착)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, verb, by] = m;
  const did = { 맡기: "맡김", 배정하: "배정함", 할당하: "할당함", 넘기: "넘김", 지정하: "지정함", 초대하: "초대함", 공유하: "공유함" }[verb]!;
  return { axis: "경계값", note: `${did} → ${by}`, ask: `${josa(by, "을", "를")} 꺼 둔 사람에게 ${verb}면`, points: [
    { label: "다른 사람에게", value: `다른 사람에게 ${josa(what, "을", "를")} ${did}`, applies: true, expected: `그 사람에게만 ${josa(by, "이", "가")} 한 번 가고, 누르면 그 ${josa(what, "으로", "로")} 간다` },
    { label: "나에게", value: `나에게 ${josa(what, "을", "를")} ${did}`, applies: false, expected: `내게 ${josa(by, "이", "가")} 오지 않는다` },
    { label: "바로 바꿈", value: `${did}, 곧바로 다른 사람으로 바꿈`, applies: true, open: true, expected: `먼저 사람에게도 ${josa(by, "이", "가")} 가는지 기록해 PM에게 확인한다` },
    { label: "내용만 고침", value: `사람은 그대로 두고 ${what} 내용만 고침`, applies: false, expected: `${josa(by, "이", "가")} 다시 가지 않는다` },
    { label: "이미 나간 사람", value: `모임에서 나간 사람에게 ${did}`, applies: false, expected: "고를 수 없다" },
  ] };
}

/** "글자 크기를 바꾸면 쪽수가 다시 계산된다" */
function reflow(text: string): Situations | undefined {
  const m = text.match(/(글자 크기|글꼴|줄 간격|여백|화면 방향|창 크기)[을를]\s*(?:바꾸|조절하|변경하|키우|줄이)면\s+([가-힣]+)[이가]\s*(?:다시|새로|자동으로|맞춰)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, count] = m;
  return { axis: "경계값", note: `${what} 바꿈`, ask: `${josa(what, "을", "를")} 바꾼 뒤 보던 자리가 어떻게 되는지에 따라`, points: [
    { label: "보던 자리", value: `가운데쯤을 보다가 ${josa(what, "을", "를")} 바꿈`, applies: true, expected: "보던 문장이 그대로 화면에 있다. 처음으로 돌아가지 않는다" },
    { label: "가장 크게", value: `${josa(what, "을", "를")} 가장 큰 쪽 끝까지`, applies: true, expected: "글자가 잘리거나 겹치지 않고, 버튼도 누를 수 있다" },
    { label: "가장 작게", value: `${josa(what, "을", "를")} 가장 작은 쪽 끝까지`, applies: true, expected: "글자가 잘리거나 겹치지 않는다" },
    { label: "되돌림", value: "바꿨다가 처음 값으로 되돌림", applies: true, expected: `${josa(count, "이", "가")} 처음과 같아진다` },
    { label: "표시해 둔 것", value: "책갈피나 밑줄이 있는 상태에서 바꿈", applies: true, expected: "표시가 같은 문장에 그대로 붙어 있다" },
  ] };
}

/** "책을 다시 열면 마지막으로 읽던 쪽이 열린다" */
function lastSeen(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+?)[을를이가]?\s*다시\s*(?:열|켜|들어가|실행하|시작하)면\s+(?:마지막(?:으로|에)?|전에|이전에)\s*(보던|읽던|하던|듣던|작성하던|본|읽은)\s*([가-힣]+)[이가을를부에으]/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, did, where] = m;
  const thing = `${did} ${where}`;
  return { axis: "경계값", note: `${thing} 기억`, ask: "다른 기기에서 더 뒤까지 갔으면", points: [
    { label: "그냥 끔", value: `닫지 않고 앱을 강제로 끈 뒤 ${what} 다시 엶`, applies: true, expected: `${josa(thing, "이", "가")} 그대로 나온다` },
    { label: "처음 엶", value: `한 번도 열지 않은 ${josa(what, "을", "를")} 엶`, applies: false, expected: "맨 처음이 나온다" },
    { label: "앞으로 되돌아감", value: "뒤쪽까지 갔다가 앞쪽으로 돌아와서 닫음", applies: true, expected: "닫을 때 있던 앞쪽이 나온다. 가장 멀리 간 곳이 아니다" },
    { label: "다른 것을 열었다 옴", value: `다른 ${josa(what, "을", "를")} 열어 본 뒤 원래 것을 다시 엶`, applies: true, expected: `각각 따로 기억해 원래 것의 ${josa(thing, "이", "가")} 나온다` },
    { label: "비행기 모드", value: "인터넷을 끊고 다시 엶", applies: true, expected: `이 기기에서 ${josa(thing, "이", "가")} 나온다` },
  ] };
}

/** "화면 오른쪽을 누르면 다음 쪽으로 넘어간다" */
function tapSide(text: string): Situations | undefined {
  const m = text.match(/(오른쪽|왼쪽|위쪽|아래쪽|가장자리)[을를]\s*(?:누르|탭하|두드리|터치하|두 번 누르)면\s+(다음|이전)\s*([가-힣]+?)(?:으로|로|[이가을를])\s*(?:넘어|이동|나온|보여|바뀐|넘긴)/);
  if (!m || /"/.test(text)) return undefined;
  const [, side, dir, what] = m;
  const end = dir === "다음" ? "마지막" : "첫";
  return { axis: "경계값", note: `${side} 누름`, ask: `${end} ${what}에서 누르면`, points: [
    { label: "한 번", value: `${side}을 한 번 누름`.replace("가장자리을", "가장자리를"), applies: true, expected: `${dir} ${what} 하나만 넘어간다` },
    { label: "빠르게 세 번", value: `${side}을 빠르게 세 번 누름`.replace("가장자리을", "가장자리를"), applies: true, expected: `세 ${what} 넘어간다. 건너뛰거나 멈추지 않는다` },
    { label: `${end} ${what}`, value: `${end} ${what}에서 누름`, applies: false, open: true, expected: "빈 화면이나 오류 없이 어떻게 되는지 기록해 PM에게 확인한다" },
    { label: "누르는 자리에 링크", value: `${side}에 있는 링크나 그림을 누름`, applies: false, expected: `링크나 그림이 열리고 ${josa(what, "은", "는")} 넘어가지 않는다` },
    { label: "글을 고르는 중", value: `글을 길게 눌러 고른 상태에서 ${side}을 누름`.replace("가장자리을", "가장자리를"), applies: false, expected: `고른 것만 풀리고 ${josa(what, "은", "는")} 넘어가지 않는다` },
  ] };
}

/** "다른 기기에서 읽던 위치를 이어서 볼 수 있다" */
function otherDevice(text: string): Situations | undefined {
  const m = text.match(/다른\s*(?:기기|휴대폰|PC|컴퓨터|태블릿)에서(?:도)?\s+(?:([가-힣]+(?: [가-힣]+)?)[을를]\s*)?(?:이어서|이어|계속|그대로)\s*([가-힣]+)\s*수 있/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1] ?? "하던 것";
  return { axis: "경계값", note: "두 기기", ask: "두 기기의 내용이 다를 때 어느 쪽을 따르는지에 따라", points: [
    { label: "바로 이어서", value: "휴대폰에서 닫고 바로 태블릿에서 엶", applies: true, expected: `휴대폰에서 ${josa(what, "이", "가")} 태블릿에 나온다` },
    { label: "인터넷 없이 한 것", value: "휴대폰을 비행기 모드로 두고 더 진행한 뒤 다시 연결하고 태블릿에서 엶", applies: true, expected: "연결한 뒤에는 더 진행한 곳이 나온다" },
    { label: "둘 다 켜 둠", value: "두 기기에서 동시에 열어 두고 서로 다른 곳까지 진행", applies: true, open: true, expected: "어느 쪽을 따르는지, 묻는지 기록해 PM에게 확인한다" },
    { label: "다른 계정", value: "태블릿에 다른 계정으로 로그인", applies: false, expected: `휴대폰에서 ${josa(what, "이", "가")} 보이지 않는다` },
    { label: "시계가 다름", value: "태블릿의 시계를 하루 뒤로 맞춤", applies: true, expected: "오래된 것이 최근 것을 덮지 않는다" },
  ] };
}

/** "대여한 책은 기간이 끝나면 책장에서 사라진다" */
function periodOver(text: string): Situations | undefined {
  const m = text.match(/(대여|구독|예약|공유|초대|발급)한\s+([가-힣]+)[은는이가]\s+([가-힣]*\s?기간|기한)[이가]\s*(?:끝나|지나|만료되)면\s+([^."]+)/);
  if (!m || extractBounds(text).length) return undefined;
  const [, how, what, term, rest] = m;
  const act = rest.trim();
  return { axis: "경계값", note: `${how} ${term} 끝`, ask: `${josa(what, "을", "를")} 쓰는 도중에 ${josa(term, "이", "가")} 끝나면`, points: [
    { label: "끝나기 직전", value: `${josa(term, "이", "가")} 끝나기 1분 전`, applies: false, expected: `아직 쓸 수 있다. 다음이 일어나지 않는다: ${act}` },
    { label: "끝난 직후", value: `${josa(term, "이", "가")} 끝나고 1분 뒤`, applies: true, expected: `다음이 일어난다: ${act}` },
    { label: "쓰는 도중", value: `${josa(what, "을", "를")} 열어 둔 채 ${josa(term, "이", "가")} 끝남`, applies: true, open: true, expected: "바로 닫히는지, 나갈 때까지 쓸 수 있는지 기록해 PM에게 확인한다" },
    { label: "기기 시계를 되돌림", value: "인터넷을 끊고 기기 시계를 하루 전으로 되돌림", applies: true, expected: `되돌려도 끝난 ${josa(what, "을", "를")} 쓸 수 없다` },
    { label: `다시 ${how}`, value: `끝난 뒤 같은 ${josa(what, "을", "를")} 다시 ${how}`, applies: true, open: true, expected: "전에 남긴 기록이 이어지는지 기록해 PM에게 확인한다" },
  ] };
}

/** "책 전체에서 단어를 검색할 수 있다" */
function findIn(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)\s*(?:전체|안|본문|내용|속)?에서\s+(단어|글자|낱말|문장|내용|키워드|본문)[을를]\s*(?:검색할|찾을|찾아볼)\s*수 있/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const word = m[2];
  return { axis: "경계값", note: `${word} 찾기`, ask: `찾는 ${josa(word, "이", "가")} 없으면`, points: [
    { label: "여러 번 나옴", value: `여러 곳에 나오는 ${word}`, applies: true, expected: "나온 곳이 빠짐없이 나오고, 누르면 그 자리로 간다" },
    { label: "없음", value: `한 번도 나오지 않는 ${word}`, applies: false, expected: "결과가 없다는 것을 알 수 있다" },
    { label: "줄이 바뀌는 곳", value: `줄이나 쪽이 바뀌는 곳에 걸친 ${word}`, applies: true, expected: "그곳도 찾는다" },
    { label: "대소문자·빈칸", value: "영어 대소문자를 바꾸거나 앞뒤에 빈칸을 붙임", applies: true, open: true, expected: "같은 결과가 나오는지 기록해 PM에게 확인한다" },
    { label: "기호", value: "%, *, 괄호, 따옴표", applies: true, expected: "그 기호가 있는 곳만 나온다. 전부 나오거나 오류가 나지 않는다" },
  ] };
}

/** "책을 다 읽으면 별점을 남기라는 창이 뜬다" */
function askAfter(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+[을를이가])\s*((?:다|모두|끝까지)\s*[가-힣]+?|완료하|마치|끝내|끝나)으?면\s+(?:([가-힣]+)[을를]\s*)?[^."]*?(?:라는|하는|묻는|요청하는|권하는)\s*(창|팝업|안내|화면)[이가]\s*(?:뜬|나온|열린|나타)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, done, , box] = m;
  const did = `${what} ${done}`;
  return { axis: "경계값", note: `끝난 뒤 ${box}`, ask: `${josa(box, "을", "를")} 닫은 사람이 다시 끝까지 가면`, points: [
    { label: "처음 끝냄", value: `처음으로 ${did}는 순간`, applies: true, expected: `${josa(box, "이", "가")} 한 번 뜬다` },
    { label: "이미 답한 사람", value: "이미 답한 뒤 다시 끝까지 감", applies: false, expected: `${josa(box, "이", "가")} 다시 뜨지 않는다` },
    { label: "닫음", value: `답하지 않고 ${josa(box, "을", "를")} 닫음`, applies: true, expected: "하던 화면으로 돌아가고, 답한 것으로 저장되지 않는다" },
    { label: "건너뛰어 끝으로", value: "중간을 건너뛰고 맨 끝으로 감", applies: false, open: true, expected: "끝낸 것으로 보는지 기록해 PM에게 확인한다" },
    { label: "끝에서 왔다 갔다", value: "맨 끝과 그 앞을 세 번 오감", applies: true, expected: `${josa(box, "이", "가")} 여러 번 뜨지 않는다` },
  ] };
}

/** "어두운 곳에서는 자동으로 배경이 검은색으로 바뀐다" */
function bySensor(text: string): Situations | undefined {
  const m = text.match(/(어두운|밝은|시끄러운|조용한)\s*(?:곳|데|장소|환경)에서는?\s+(?:자동으로\s*)?([^."]+)/);
  if (!m || /"/.test(text) || !/자동|바뀐|바뀌|커진|작아|켜진|꺼진/.test(text)) return undefined;
  const [, at, rest] = m;
  const act = rest.replace(/^자동으로\s*/, "").trim();
  const other = { 어두운: "밝은", 밝은: "어두운", 시끄러운: "조용한", 조용한: "시끄러운" }[at]!;
  return { axis: "경계값", note: `${at} 곳`, ask: `얼마나 ${{ 어두운: "어두워", 밝은: "밝아", 시끄러운: "시끄러워", 조용한: "조용해" }[at]}야 바뀌는지에 따라`, points: [
    { label: `${at} 곳`, value: `${other} 곳에서 ${at} 곳으로 옮김`, applies: true, expected: `다음이 일어난다: ${act}` },
    { label: `다시 ${other} 곳`, value: `다시 ${other} 곳으로 옮김`, applies: false, expected: "원래대로 돌아온다" },
    { label: "잠깐 가림", value: "손으로 1초 가렸다 뗌", applies: false, expected: "깜빡이듯 바뀌지 않는다" },
    { label: "직접 고른 사람", value: "설정에서 직접 골라 둔 상태", applies: false, open: true, expected: "직접 고른 것이 앞서는지 기록해 PM에게 확인한다" },
    { label: "센서를 못 씀", value: "센서가 없는 기기이거나 권한을 거절함", applies: false, expected: "오류 없이 원래 화면을 쓸 수 있고, 직접 바꿀 수 있다" },
  ] };
}

/** "처음 4시간은 2,000원이고 이후 1시간마다 500원이 추가된다" */
function baseThenStep(text: string): Situations | undefined {
  const m = text.match(/(?:처음|최초|기본)\s*(\d+)\s*(시간|분|일|km|개|장|건)(?:까지)?[은는]?\s*([\d,]+)\s*원[^.]*?(?:이후|그 뒤|초과|넘으면|추가)[^.\d]*?(\d+)\s*(시간|분|일|km|개|장|건)\s*(?:마다|당)\s*([\d,]+)\s*원/);
  if (!m || m[2] !== m[5]) return undefined;
  const num = (s: string) => Number(s.replace(/,/g, ""));
  const [first, base, step, more] = [num(m[1]), num(m[3]), num(m[4]), num(m[6])];
  const unit = m[2];
  if (!first || !step) return undefined;
  const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
  const fine = unit === "시간" ? "1분" : unit === "일" ? "1시간" : unit === "분" && step > 1 ? "1분" : undefined;
  return { axis: "경계값", note: `기본 ${first}${unit} ${won(base)}, 이후 ${step}${unit}마다 ${won(more)}`, points: [
    { label: `기본 끝 (${first}${unit})`, value: `${first}${unit}`, applies: true, expected: `${won(base)}이다. 추가 요금이 없다` },
    { label: "한 번 추가", value: `${first + step}${unit}`, applies: true, expected: `${won(base + more)}이다 (${won(base)} + ${won(more)})` },
    { label: "세 번 추가", value: `${first + step * 3}${unit}`, applies: true, expected: `${won(base + more * 3)}이다 (${won(base)} + ${won(more)} × 3)` },
    { label: "바로 끝냄", value: unit === "시간" || unit === "분" || unit === "일" ? "시작하고 바로 끝냄" : `1${unit}`, applies: true, expected: `${won(base)}이다` },
    ...(fine ? [{ label: "조금 넘김", value: `${first}${unit} ${fine}`, applies: true, open: true, expected: `${josa(won(base + more), "을", "를")} 받는지 ${josa(won(base), "을", "를")} 받는지 기록해 PM에게 확인한다` }] : []),
  ] };
}

/** "빈 칸은 초록색, 사용 중인 칸은 회색으로 표시한다" */
function stateColors(text: string): Situations | undefined {
  if (/"/.test(text) || !/색(?:으로|이)/.test(text)) return undefined;
  const all = [...text.matchAll(/([가-힣]+(?: [가-힣]+){0,2}?)[은는]\s+([가-힣]+색)/g)].map((m) => [m[1], m[2]] as const);
  if (all.length < 2) return undefined;
  const [[a, ca], [b, cb]] = all;
  return { axis: "경계값", note: "상태별 색", ask: `고장처럼 ${all.map(([x]) => x).join(", ")} 어느 쪽도 아닐 때`, points: [
    ...all.map(([x, c]) => ({ label: x, value: x, applies: true, expected: `${c}이다` })),
    { label: "보는 도중 바뀜", value: `화면을 켜 둔 채 ${josa(a, "이", "가")} ${josa(b, "으로", "로")} 바뀜`, applies: true, expected: `다시 열지 않아도 ${ca}에서 ${cb}으로 바뀐다` },
    { label: "색을 구분하기 어려운 사람", value: "화면을 흑백으로 바꿈", applies: true, expected: "색이 아니어도 글자나 그림으로 구분할 수 있다" },
  ] };
}

/** "결제가 끝나면 문이 자동으로 열린다" */
function doneOpens(text: string): Situations | undefined {
  const m = text.match(/(결제|인증|예약|확인|본인 확인|승인)[이가]\s*(?:끝나|완료되|되)면\s+([가-힣]*\s?(?:문|게이트|차단기|뚜껑|잠금|자물쇠))[이가]\s*(?:자동으로\s*|바로\s*)?(열린|열려|풀린|올라간)/);
  if (!m || /"/.test(text)) return undefined;
  const [, act, , ] = m;
  const door = m[2].trim();
  const end = m[3].replace(/려$/, "린");
  return { axis: "경계값", note: `${act} → ${door}`, ask: `${josa(act, "은", "는")} 됐는데 ${josa(door, "이", "가")} 움직이지 않으면`, points: [
    { label: `${act} 끝`, value: `${act} 완료`, applies: true, expected: `고른 곳의 ${door}만 ${end}다` },
    { label: `${act} 취소`, value: `${act} 화면에서 취소`, applies: false, expected: `${josa(door, "은", "는")} 그대로 닫혀 있다` },
    { label: `${act} 실패`, value: `${josa(act, "이", "가")} 거절됨`, applies: false, expected: `${josa(door, "은", "는")} 그대로 닫혀 있고, 실패한 이유를 알 수 있다` },
    { label: "직후 연결 끊김", value: `${act} 직후 인터넷이 끊김`, applies: true, open: true, expected: `${josa(door, "이", "가")} ${end.replace(/린$/, "리")}는지, 아니면 ${josa(act, "이", "가")} 취소되는지 기록해 PM에게 확인한다`.replace("올라간는지", "올라가는지") },
    { label: "걸려서 못 움직임", value: `${josa(door, "을", "를")} 손으로 막음`, applies: false, expected: "움직이지 못했다는 것을 알 수 있고, 도움을 청할 방법이 있다" },
  ] };
}

/** "문을 닫으면 자동으로 잠긴다" */
function shutLocks(text: string): Situations | undefined {
  const m = text.match(/([가-힣]*\s?(?:문|뚜껑|서랍|덮개))[을를이가]\s*(?:닫으|닫히)면\s+(?:자동으로|바로|저절로)\s*(잠긴|잠겨|잠근)/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const door = m[1].trim();
  return { axis: "경계값", note: `${door} 닫힘 → 잠김`, ask: "안에 두고 잘못 닫았으면", points: [
    { label: "꼭 닫음", value: `${josa(door, "을", "를")} 끝까지 닫음`, applies: true, expected: "잠긴다. 당겨도 열리지 않고, 잠겼다는 것을 알 수 있다" },
    { label: "덜 닫힘", value: `${josa(door, "을", "를")} 살짝 덜 닫음`, applies: false, expected: "잠긴 것으로 표시되지 않고, 덜 닫혔다는 것을 알 수 있다" },
    { label: "물건이 낌", value: `끈이나 옷자락이 ${door} 틈에 낀 채 닫음`, applies: false, expected: "잠긴 것으로 표시되지 않는다" },
    { label: "닫자마자 당김", value: "닫고 바로 당김", applies: true, open: true, expected: "잠기기까지 몇 초가 걸리는지 기록해 PM에게 확인한다" },
    { label: "빈 채로 닫음", value: "아무것도 넣지 않고 닫음", applies: true, open: true, expected: "그대로 잠기는지, 다시 묻는지 기록해 PM에게 확인한다" },
  ] };
}

/** "큰 칸이 모두 차면 큰 칸을 고를 수 없다" */
function allTaken(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[이가은는]\s*(?:모두|다|전부|꽉)\s*(?:차면|찼으면|사용 중이면|나가면|팔리면|예약되면)\s+[^."]*?(고를|선택할|예약할|신청할|맡길|이용할|주문할|들어갈)\s*수 없/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const [, what, act] = m;
  return { axis: "경계값", note: `${what} 모두 참`, ask: `${josa(what, "이", "가")} 모두 찼을 때 기다리거나 다른 것을 권하는지에 따라`, points: [
    { label: "하나 남음", value: `${josa(what, "이", "가")} 하나 남음`, applies: false, expected: `${act} 수 있다` },
    { label: "모두 참", value: `${josa(what, "이", "가")} 모두 참`, applies: true, expected: `${act} 수 없고, 모두 찼다는 것을 알 수 있다` },
    { label: "하나를 두 사람이", value: "하나 남은 것을 두 사람이 동시에 누름", applies: true, expected: "한 사람만 된다. 다른 사람은 이미 찼다는 것을 알 수 있다" },
    { label: "다시 비움", value: "모두 찬 화면을 켜 둔 채 하나가 비워짐", applies: false, expected: `다시 ${act} 수 있게 바뀐다` },
    { label: "고장 난 것", value: "하나가 고장이고 나머지가 모두 참", applies: true, expected: `고장 난 것도 ${act} 수 없다` },
  ] };
}

/** "짐을 찾으면 영수증을 문자로 보낸다" */
function sendsProof(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[을를이가]?\s*([가-힣]+)으?면\s+(?:자동으로\s*)?([가-힣]*(?:영수증|확인서|증명서|명세서|안내문|이용권|예약 번호))[을를이가]\s*(문자|메일|이메일|카카오톡|알림톡)(?:으로|로)\s*(?:보낸|간다|발송|전송|받)/);
  if (!m || /"/.test(text)) return undefined;
  const [, , , paper, by] = m;
  return { axis: "경계값", note: `${paper} → ${by}`, ask: `${josa(by, "이", "가")} 가지 않았을 때 ${josa(paper, "을", "를")} 다시 받는 방법은`, points: [
    { label: "내용", value: "끝낸 직후", applies: true, expected: `${josa(paper, "이", "가")} 한 번 오고, 금액과 날짜와 시각이 실제와 같다` },
    { label: "잘못된 연락처", value: `없는 번호나 주소로 등록한 상태`, applies: false, expected: `하던 일은 끝나고, ${josa(paper, "을", "를")} 다시 받을 방법이 있다` },
    { label: "보내는 곳 장애", value: `${by} 서비스가 멈춘 상태`, applies: false, open: true, expected: "나중에 다시 보내는지 기록해 PM에게 확인한다" },
    { label: "개인정보", value: `${by} 화면을 옆 사람이 봄`, applies: true, expected: "비밀번호, 카드 번호 전체가 적혀 있지 않다" },
  ] };
}

/** "비밀번호를 잊으면 휴대폰 인증으로 찾을 수 있다" */
function forgotten(text: string): Situations | undefined {
  const m = text.match(/(비밀번호|아이디|인증 번호|보관 번호|예약 번호|핀 번호)[을를]\s*(?:잊으면|잊었으면|잊어버리면|잃어버리면|모르면|잊은 경우)\s+([가-힣]+?(?: [가-힣]+?)??)(?:으로|로)\s*(?:다시\s*)?(찾|재설정|바꾸|새로 정|확인|변경)[가-힣]*\s*(?:수 있|한다|된다)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, by] = m;
  return { axis: "경계값", note: `${what} 잊음`, ask: `휴대폰 번호가 바뀌어 ${josa(by, "을", "를")} 할 수 없으면`, points: [
    { label: "본인", value: `등록한 사람이 ${by}`, applies: true, expected: `다시 쓸 수 있게 된다. 전에 쓰던 ${josa(what, "을", "를")} 화면에 그대로 보여 주지 않는다` },
    { label: "다른 사람", value: `등록하지 않은 사람이 ${by}`, applies: false, expected: "찾을 수 없고, 누가 등록했는지도 알려 주지 않는다" },
    { label: "틀린 인증", value: "인증 번호를 틀리게 넣음", applies: false, expected: "찾을 수 없다" },
    { label: "지난 인증 번호", value: "인증 번호를 두 번 받고 먼저 온 것을 넣음", applies: false, expected: "찾을 수 없고, 새로 온 번호를 넣으라고 안내한다" },
    { label: `바꾼 뒤 옛 ${what}`, value: `새로 정한 뒤 옛 ${josa(what, "을", "를")} 넣음`, applies: false, expected: "더는 통하지 않는다" },
  ] };
}

/** "외운 단어는 1일, 3일, 7일 뒤에 다시 나온다" */
function spacedDays(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[은는이가을를]\s+((?:\d+\s*(?:일|주|시간|개월)\s*(?:,|·|\/|와|과|그리고)\s*)+\d+\s*(일|주|시간|개월))\s*(?:뒤|후|지나)에?\s*(?:각각\s*)?(?:다시|또|복습)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  const unit = m[3];
  const days = [...m[2].matchAll(/\d+/g)].map((x) => Number(x[0]));
  if (days.length < 2 || days.some((d, i) => i > 0 && d <= days[i - 1])) return undefined;
  const last = days[days.length - 1];
  return { axis: "경계값", note: `${days.join(", ")}${unit} 뒤`, ask: `${days[0]}${unit} 뒤에 접속하지 않고 건너뛰면`, points: [
    ...days.map((d) => ({ label: `${d}${unit} 뒤`, value: `${d}${unit} 뒤`, applies: true, expected: `${josa(what, "이", "가")} 다시 나온다` })),
    { label: "사이의 날", value: `${days[days.length - 2] + 1 < last ? days[days.length - 2] + 1 : last + 1}${unit} 뒤`, applies: false, expected: "다시 나오지 않는다" },
    { label: "끝난 다음", value: `${last + days[0]}${unit} 뒤`, applies: false, open: true, expected: "더 나오는지, 끝인지 기록해 PM에게 확인한다" },
  ] };
}

/** "틀린 단어는 오답 노트에 모인다" */
function piledIn(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+한? [가-힣]+(?: [가-힣]+)?|틀린 [가-힣]+)[은는이가]\s+(?:자동으로\s*)?([가-힣]+(?: [가-힣]+)?)에\s*(?:자동으로\s*)?(모인|쌓인|담긴|들어간|추가된)다/);
  if (!m || /"/.test(text) || extractBounds(text).length || !/(노트|함|목록|폴더|보관함|바구니|모음)$/.test(m[2])) return undefined;
  const [, what, box] = m;
  return { axis: "경계값", note: `${what} → ${box}`, ask: `${box}에서 빠지는 때는`, points: [
    { label: "처음", value: `${josa(what, "이", "가")} 하나 생김`, applies: true, expected: `${box}에 한 건이 생긴다` },
    { label: "같은 것이 다시", value: `같은 것이 세 번 되풀이됨`, applies: true, expected: `${box}에 세 건이 아니라 한 건만 있다` },
    { label: "해당하지 않는 것", value: `${josa(what, "이", "가")} 아닌 것`, applies: false, expected: `${box}에 들어가지 않는다` },
    { label: "비어 있을 때", value: `아직 하나도 없을 때 ${josa(box, "을", "를")} 엶`, applies: false, expected: "비어 있다는 것과 어떻게 채워지는지 알 수 있다" },
    { label: "원래 것을 지움", value: `원래 것을 지운 뒤 ${josa(box, "을", "를")} 엶`, applies: true, open: true, expected: "함께 사라지는지 기록해 PM에게 확인한다. 눌렀을 때 오류가 나지 않는다" },
  ] };
}

/** "이미 있는 단어를 추가하면 뜻만 합쳐진다" */
function mergeSame(text: string): Situations | undefined {
  const m = text.match(/이미\s*(?:있는|등록한|등록된|담은|저장한)\s+([가-힣]+)[을를]\s*(?:다시\s*|또\s*)?(추가하|등록하|담으|저장하|넣으)면\s+([가-힣]+)[만이가]\s*(?:합쳐진|더해진|늘어난|바뀐|갱신된)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, , part] = m;
  return { axis: "경계값", note: `같은 ${what}`, points: [
    { label: "똑같은 것", value: `${part}까지 똑같은 ${what}`, applies: true, expected: `${josa(what, "이", "가")} 둘로 늘지 않고, 같은 ${josa(part, "이", "가")} 두 번 적히지 않는다` },
    { label: `${josa(part, "이", "가")} 다름`, value: `${josa(part, "이", "가")} 다른 같은 ${what}`, applies: true, expected: `${josa(what, "은", "는")} 하나이고, 전에 있던 ${part}도 남아 있다` },
    { label: "대소문자·빈칸", value: "대소문자가 다르거나 앞뒤에 빈칸이 있음", applies: true, open: true, expected: "같은 것으로 보는지 기록해 PM에게 확인한다" },
    { label: "기록", value: `오래 써 온 ${josa(what, "을", "를")} 다시 추가`, applies: true, expected: "그동안 쌓인 기록과 표시가 처음으로 돌아가지 않는다" },
  ] };
}

/** "시험은 4지선다로 나오고 보기는 매번 섞인다" */
function shuffled(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[은는이가](?:\s*순서가)?\s*(?:매번|풀 때마다|열 때마다|무작위로|랜덤으로|할 때마다)\s*(?:무작위로\s*)?(?:섞인|섞여|바뀐|달라진|나온)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  const n = Number(text.match(/(\d)\s*지\s*선다/)?.[1] ?? 0);
  return { axis: "경계값", note: `${what} 섞기`, points: [
    { label: "열 번", value: "같은 것을 열 번 엶", applies: true, expected: `${what} 순서가 늘 같지는 않다. 정답이 한 자리에만 있지 않다` },
    { label: "채점", value: `정답이 첫 번째일 때와 마지막일 때`, applies: true, expected: "두 경우 모두 맞게 채점된다" },
    { label: "겹침", value: `${josa(what, "을", "를")} 모두 읽음`, applies: true, expected: `같은 ${josa(what, "이", "가")} 두 번 나오지 않고, 정답은 하나다` },
    { label: "푸는 도중", value: "고르기 전에 화면을 돌리거나 앱을 나갔다 옴", applies: true, expected: `보고 있던 ${josa(what, "이", "가")} 다시 섞이지 않는다` },
    ...(n ? [{ label: "재료가 모자람", value: `전체가 ${n - 1}개뿐일 때`, applies: false, open: true, expected: `${josa(what, "을", "를")} ${n}개 채우지 못할 때 어떻게 되는지 기록해 PM에게 확인한다` }] : []),
  ] };
}

/** "시험을 도중에 나가면 다음에 이어서 풀 수 있다" */
function leaveMidway(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+?)[을를에이]?서?\s*(?:도중에|중간에)\s*(?:나가|그만두|멈추|종료하|닫으?)면\s+(?:나중에|다음에|다시 들어와)?\s*(?:이어서|이어|계속)\s*([가-힣]+)\s*수 있/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${what} 도중에 나감`, ask: `이어서 할 수 있는 기간이 지나거나 ${josa(what, "이", "가")} 바뀌면`, points: [
    { label: "가운데서 나감", value: `절반쯤에서 뒤로 가기로 나갔다 다시 들어옴`, applies: true, expected: "나간 자리부터 이어지고, 앞에서 고른 답이 남아 있다" },
    { label: "강제로 꺼짐", value: "앱을 강제로 끄거나 전화가 옴", applies: true, expected: "마지막으로 답한 자리부터 이어진다" },
    { label: "시간", value: `제한 시간이 있는 ${josa(what, "을", "를")} 나갔다가 10분 뒤에 들어옴`, applies: true, open: true, expected: "나가 있던 시간이 흐르는지 기록해 PM에게 확인한다" },
    { label: "처음부터", value: "이어서 하지 않고 처음부터 고름", applies: false, expected: "앞에서 고른 답이 섞이지 않는다" },
    { label: "다 끝낸 뒤", value: `${josa(what, "을", "를")} 끝까지 마친 뒤 다시 들어옴`, applies: false, expected: "이어서 하라고 나오지 않는다" },
  ] };
}

/** "엑셀 파일로 단어를 한꺼번에 올릴 수 있다" */
function bulkFile(text: string): Situations | undefined {
  const m = text.match(/(엑셀|CSV|csv|파일|스프레드시트)(?:\s*파일)?(?:로|을|를)\s+(?:([가-힣]+(?: [가-힣]+)?)[을를]\s*)?(?:올려\s*)?(?:한꺼번에|한 번에|일괄|대량으로)\s*(?:올릴|등록할|추가할|가져올|업로드할)\s*수 있/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const what = m[2] ?? "항목";
  return { axis: "경계값", note: `파일로 ${what} 올리기`, ask: "일부 줄만 잘못됐으면", points: [
    { label: "올바른 파일", value: `${what} 100개가 든 파일`, applies: true, expected: "100개가 모두 들어가고, 몇 개가 들어갔는지 알 수 있다" },
    { label: "한 줄만 잘못", value: "100줄 가운데 한 줄이 비었거나 형식이 다름", applies: false, open: true, expected: "나머지가 들어가는지, 모두 취소되는지 기록해 PM에게 확인한다. 몇 번째 줄이 문제인지는 알 수 있어야 한다" },
    { label: "같은 파일을 두 번", value: "같은 파일을 다시 올림", applies: true, expected: `같은 ${josa(what, "이", "가")} 두 벌이 되지 않는다` },
    { label: "다른 형식", value: "이름만 바꾼 사진 파일", applies: false, expected: "올라가지 않고, 올릴 수 있는 형식을 알려 준다" },
    { label: "제목 줄만", value: "제목 줄만 있고 내용이 없는 파일", applies: false, expected: `들어간 것이 없다는 것을 알 수 있다. 제목이 ${josa(what, "으로", "로")} 들어가지 않는다` },
    { label: "한글·쉼표", value: "한글과 쉼표, 줄바꿈이 든 칸", applies: true, expected: "글자가 깨지거나 칸이 밀리지 않는다" },
  ] };
}

/** "하루 목표 단어 수를 정할 수 있다" */
function setAmount(text: string): Situations | undefined {
  const m = text.match(/((?:하루|매일|일주일|한 달|주간|월간)?\s*(?:목표|예산|한도)(?: [가-힣]+){0,2}?)[을를]\s*(?:직접\s*)?(?:정할|설정할|바꿀|고를)\s*수 있/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const what = m[1].trim();
  return { axis: "경계값", note: what, ask: `${josa(what, "은", "는")} 가장 작게, 가장 크게 얼마까지 정할 수 있고 벗어나면`, points: [
    { label: "0", value: `${josa(what, "을", "를")} 0으로`, applies: false, open: true, expected: "정할 수 있는지, 목표가 없는 것으로 보는지 기록해 PM에게 확인한다" },
    { label: "아주 큰 수", value: `${josa(what, "을", "를")} 99999로`, applies: false, expected: "저장되지 않거나 화면이 깨지지 않고 표시된다" },
    { label: "숫자가 아님", value: "소수, 음수, 글자", applies: false, expected: "저장되지 않고, 어떤 값을 넣어야 하는지 알 수 있다" },
    { label: "도중에 올림", value: "이미 이룬 뒤 더 크게 바꿈", applies: true, open: true, expected: "이룬 것이 취소되는지 기록해 PM에게 확인한다" },
    { label: "도중에 내림", value: "이미 한 것보다 작게 바꿈", applies: true, expected: "이룬 것으로 바뀐다. 100%를 넘어도 화면이 깨지지 않는다" },
  ] };
}

/** "철자가 한 글자 틀리면 아깝다고 알려 준다" */
function oneLetterOff(text: string): Situations | undefined {
  const m = text.match(/(철자|글자|답|정답|단어|스펠링)[이가]?\s*(한|두|1|2)\s*(글자|자|개)(?:만)?\s*(?:틀리|다르|틀렸으|빠지)면\s+([^."]+)/);
  if (!m || /"/.test(text)) return undefined;
  const n = m[2] === "두" || m[2] === "2" ? 2 : 1;
  const act = m[4].trim();
  return { axis: "경계값", note: `${n}글자 틀림`, ask: "이때 맞은 것으로 세는지 틀린 것으로 세는지에 따라", points: [
    { label: "모두 맞음", value: "apple → apple", applies: false, expected: `정답이다. 다음이 일어나지 않는다: ${act}` },
    { label: "글자가 바뀜", value: n === 1 ? "apple → appla" : "apple → appxa", applies: true, expected: `다음이 일어난다: ${act}` },
    { label: "글자가 빠짐", value: n === 1 ? "apple → aple" : "apple → ale", applies: true, expected: `다음이 일어난다: ${act}` },
    { label: "더 많이 틀림", value: n === 1 ? "apple → appxa" : "apple → xyzle", applies: false, expected: "그냥 틀린 것으로 나온다" },
    { label: "다른 낱말이 됨", value: "bed → bad", applies: true, open: true, expected: "한 글자 차이지만 뜻이 다른 낱말일 때 어떻게 되는지 기록해 PM에게 확인한다" },
    { label: "대소문자", value: "apple → Apple", applies: false, open: true, expected: "틀린 것으로 보는지 기록해 PM에게 확인한다" },
  ] };
}

/** "주최자가 승인해야 회의에 들어올 수 있다" */
function mustApprove(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[이가]\s*(승인|허락|수락|확인)해야(?:만)?\s+([^."]*?)\s*수 있/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const [, who, act, what] = m;
  const act2 = `${what.trim()} 수`;
  return { axis: "정상", note: `${who} ${act}`, ask: `${josa(who, "이", "가")} 오래 답하지 않으면`, points: [
    { label: act, value: `${josa(who, "이", "가")} ${act}함`, applies: true, expected: `${act2} 있다` },
    { label: "거절", value: `${josa(who, "이", "가")} 거절함`, applies: false, expected: `${act2} 없고, 거절됐다는 것을 알 수 있다` },
    { label: "기다리는 중", value: `${act}도 거절도 하지 않음`, applies: false, expected: `${act2} 없고, 기다리는 중이라는 것을 알 수 있다` },
    { label: "기다리다 취소", value: `기다리다 취소한 뒤 ${josa(who, "이", "가")} ${act}함`, applies: false, expected: "취소한 사람에게 아무 일도 일어나지 않는다" },
    { label: "나갔다 다시", value: `${act}받고 나갔다가 다시 들어옴`, applies: true, open: true, expected: `다시 ${act}받아야 하는지 기록해 PM에게 확인한다` },
  ] };
}

/** "마이크가 꺼진 채 말하면 알려 준다" */
function offYetUsed(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[이가]\s*(꺼진|닫힌|잠긴)\s*(?:채로?|상태에서|상태로)\s*([가-힣]+)면\s+[^."]*(?:알려|알린|안내|경고|표시)/);
  if (!m || /"/.test(text)) return undefined;
  const [, gear, off, act] = m;
  const did = `${josa(gear, "이", "가")} ${off} 채`;
  return { axis: "경계값", note: `${did} ${act}`, points: [
    { label: `${off} 채`, value: `${did} 3초 동안 이어서`, applies: true, expected: `${josa(gear, "이", "가")} ${off} 것을 알 수 있다` },
    { label: "잠깐", value: `${did} 기침처럼 짧게 한 번`, applies: false, expected: "알리지 않는다" },
    { label: "주변 소리", value: `${did} 옆 사람이나 주변의 소리만 남`, applies: false, open: true, expected: "알리는지 기록해 PM에게 확인한다" },
    { label: "켠 상태", value: `${josa(gear, "이", "가")} 켜진 상태`, applies: false, expected: "알리지 않는다" },
    { label: "계속 됨", value: `${did} 1분 동안`, applies: true, expected: "알림이 겹겹이 쌓이지 않는다" },
  ] };
}

/** "화면 공유는 한 번에 한 사람만 할 수 있다" */
function oneAtOnce(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[은는을를]\s*(?:한 번에|동시에)\s*(?:한|1)\s*(?:사람|명)(?:만|씩만)\s*(?:[가-힣]+\s*)?(?:수 있|가능)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${what} 한 사람만`, ask: `다른 사람이 ${what} 중일 때 시작하면 막는지 이어받는지에 따라`, points: [
    { label: "아무도 안 함", value: "아무도 하지 않을 때 시작", applies: true, expected: "시작된다" },
    { label: "다른 사람이 하는 중", value: `다른 사람이 ${what} 중일 때 시작`, applies: false, open: true, expected: "막히는지, 앞사람 것이 멈추는지 기록해 PM에게 확인한다. 두 사람 것이 함께 나오지는 않는다" },
    { label: "동시에", value: "두 사람이 1초 안에 함께 누름", applies: true, expected: "한 사람만 된다. 다른 사람은 되지 않았다는 것을 알 수 있다" },
    { label: "하던 사람이 끊김", value: `${what} 중인 사람의 인터넷이 끊김`, applies: true, expected: "그대로 묶여 있지 않고 다른 사람이 시작할 수 있다" },
  ] };
}

/** "주최자가 나가면 다른 사람에게 주최자를 넘긴다" */
function passOn(text: string): Situations | undefined {
  const m = text.match(/(주최자|방장|관리자|리더|모임장|팀장|소유자|진행자)[이가]\s*(나가|탈퇴하|빠지|그만두)면\s+[^."]*(?:다른|남은|다음)\s*[^."]*(?:넘긴|넘어간|된다|맡는|바뀐)/);
  if (!m || /"/.test(text)) return undefined;
  const [, who] = m;
  return { axis: "경계값", note: `${who} 나감`, ask: `여럿이 남았을 때 누가 ${josa(who, "이", "가")} 되는지에 따라`, points: [
    { label: "여럿 남음", value: `${josa(who, "이", "가")} 나가고 세 사람이 남음`, applies: true, expected: `한 사람만 ${josa(who, "이", "가")} 되고, 그 사람과 다른 사람이 모두 알 수 있다` },
    { label: "아무도 안 남음", value: `혼자 있던 ${josa(who, "이", "가")} 나감`, applies: false, open: true, expected: "끝나는지 남는지 기록해 PM에게 확인한다" },
    { label: "돌아옴", value: `나갔던 ${josa(who, "이", "가")} 1분 뒤 돌아옴`, applies: true, open: true, expected: `다시 ${josa(who, "이", "가")} 되는지 기록해 PM에게 확인한다. ${josa(who, "이", "가")} 둘이 되지 않는다` },
    { label: "끊김", value: `${who}의 인터넷이 10초 끊겼다 돌아옴`, applies: false, expected: "나간 것으로 보고 바로 넘기지 않는다" },
    { label: "권한", value: `새 ${josa(who, "이", "가")} 하던 일을 이어서 함`, applies: true, expected: `새 ${who}만 할 수 있는 버튼이 보이고, 나간 사람에게는 보이지 않는다` },
  ] };
}

/** "회의를 녹화하면 모두에게 알림이 뜬다" */
function tellAll(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[을를]\s*([가-힣]+)하면\s+(?:참가자\s*|회원\s*|참여자\s*)?(?:모두|전원|모든 사람|모든 참가자)에게\s*(알림|안내|표시|문구)[이가]\s*(?:뜬|간|나온|보인)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, act, note] = m;
  const did = `${josa(what, "을", "를")} ${act}`;
  return { axis: "경계값", note: `${act} → 모두에게 ${note}`, ask: `${act}에 동의하지 않는 사람이 있으면`, points: [
    { label: "시작", value: `세 사람이 있을 때 ${did}`, applies: true, expected: `세 사람 모두에게 ${josa(note, "이", "가")} 나온다` },
    { label: "나중에 들어옴", value: `${act}하는 도중에 들어온 사람`, applies: true, expected: `들어오자마자 ${act} 중이라는 것을 알 수 있다` },
    { label: "계속 보임", value: `${act} 중 10분 뒤`, applies: true, expected: `${act} 중이라는 표시가 화면에 남아 있다` },
    { label: "멈춤", value: `${josa(act, "을", "를")} 멈춤`, applies: false, expected: `표시가 사라지고, 멈췄다는 것을 모두가 알 수 있다` },
    { label: "실패", value: `저장 공간이 없어 ${josa(act, "이", "가")} 시작되지 않음`, applies: false, expected: `${act} 중이라고 나오지 않는다` },
  ] };
}

/** "인터넷이 끊기면 자동으로 다시 연결한다" */
function reconnects(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)[이가]\s*(?:끊기|끊어지|끊겼으)면\s+(?:자동으로\s*|저절로\s*)?(?:다시|재)\s*(?:연결|접속)/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${what} 끊김 → 다시 연결`, ask: `몇 초 동안 다시 해 보고 그래도 안 되면`, points: [
    { label: "3초 끊김", value: `${josa(what, "이", "가")} 3초 끊겼다 돌아옴`, applies: true, expected: "아무것도 누르지 않아도 하던 화면으로 돌아온다" },
    { label: "끊긴 동안", value: `${josa(what, "이", "가")} 끊긴 동안의 화면`, applies: true, expected: "다시 연결하는 중이라는 것을 알 수 있다" },
    { label: "오래 끊김", value: `${josa(what, "이", "가")} 5분 끊김`, applies: false, expected: "계속 돌기만 하지 않고, 직접 다시 연결할 방법이 있다" },
    { label: "와이파이에서 데이터로", value: "와이파이를 꺼서 휴대폰 데이터로 바뀜", applies: true, expected: "하던 화면이 이어진다" },
    { label: "두 번 들어감", value: "다시 연결된 뒤의 참가자 목록이나 접속 기록", applies: true, expected: "같은 사람이 둘로 나오지 않는다" },
  ] };
}

/** "말하는 사람이 가운데에 크게 보인다" */
function spotlight(text: string): Situations | undefined {
  const m = text.match(/(말하는|발표하는|노래하는|연주하는)\s*(사람|참가자|발표자|화면)[이은는가]\s+(?:자동으로\s*)?(?:가운데|크게|맨 앞|화면)[^."]*(?:보인|나온|커진|바뀐)/);
  if (!m || /"/.test(text)) return undefined;
  const [, act, who] = m;
  const did = act.replace(/는$/, "");
  return { axis: "경계값", note: `${act} ${who} 크게`, ask: `두 사람이 함께 ${did}면`.replace("말하면", "말하면"), points: [
    { label: "한 사람", value: `한 사람이 이어서 ${did === "말하" ? "말함" : `${did}함`.replace("하함", "함")}`, applies: true, expected: `그 사람이 크게 나온다` },
    { label: "번갈아", value: "두 사람이 1초마다 번갈아", applies: true, expected: "화면이 어지럽게 계속 바뀌지 않는다" },
    { label: "짧은 소리", value: "다른 사람이 기침하거나 맞장구침", applies: false, expected: "크게 나오는 사람이 바뀌지 않는다" },
    { label: "카메라 끔", value: `카메라를 끈 사람`, applies: true, expected: "검은 화면만 나오지 않고 이름이나 사진으로 누구인지 알 수 있다" },
    { label: "아무도 안 함", value: "모두 조용함", applies: false, open: true, expected: "누가 크게 나오는지 기록해 PM에게 확인한다" },
  ] };
}

/** "배터리가 부족하면 충전대로 돌아가 충전한 뒤 이어서 청소한다" */
function chargeResume(text: string): Situations | undefined {
  const m = text.match(/(배터리|전력|전기)[가이]?\s*(?:부족하|모자라|떨어지|다 되)면\s+[^."]*충전[^."]*(?:이어서|다시)/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${what} 부족 → 충전 → 이어서`, ask: `${josa(what, "이", "가")} 몇 %일 때부터 부족한 것으로 보는지에 따라`, points: [
    { label: "도중에 부족", value: `절반쯤 했을 때 ${josa(what, "이", "가")} 부족해짐`, applies: true, expected: "충전한 뒤 멈춘 자리부터 이어진다. 이미 한 곳을 처음부터 다시 하지 않는다" },
    { label: "거의 끝났을 때", value: `조금만 남았을 때 ${josa(what, "이", "가")} 부족해짐`, applies: true, expected: "남은 곳까지 마친 뒤에 끝났다고 나온다" },
    { label: "가는 길이 막힘", value: "충전하러 가는 길을 의자로 막음", applies: false, expected: "꺼질 때까지 헤매지 않고, 어디에 멈췄는지와 도와 달라는 것을 알 수 있다" },
    { label: "충전이 안 됨", value: "충전 자리의 전원을 뽑아 둠", applies: false, expected: "충전되지 않는다는 것을 알 수 있다" },
    { label: "충전 중에 시작", value: "충전하는 도중에 사람이 시작을 누름", applies: false, open: true, expected: "바로 시작하는지, 더 충전하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "지도에서 청소하지 않을 구역을 그릴 수 있다" */
function drawZone(text: string): Situations | undefined {
  const m = text.match(/(지도|도면|평면도)에서?\s+([^."]*(?:않을|금지|제외할)[^."]*?(구역|영역|곳))[을를]\s*(?:그릴|정할|지정할|표시할|고를)\s*수 있/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const what = m[3];
  return { axis: "경계값", note: m[2], ask: `지도가 바뀌면 그려 둔 ${josa(what, "이", "가")} 남는지에 따라`, points: [
    { label: "바로 안", value: `그린 ${what}의 선 바로 안쪽`, applies: true, expected: "들어가지 않는다" },
    { label: "바로 밖", value: `그린 ${what}의 선 바로 바깥쪽`, applies: false, expected: "빠뜨리지 않고 한다" },
    { label: "하는 도중에 그림", value: `이미 하고 있을 때 지금 있는 자리에 ${josa(what, "을", "를")} 그림`, applies: true, open: true, expected: "그 자리에서 나오는지, 다음부터 적용되는지 기록해 PM에게 확인한다" },
    { label: "모두 덮음", value: `${josa(what, "을", "를")} 지도 전체에 그림`, applies: true, expected: "할 곳이 없어 시작할 수 없다는 것을 알 수 있다" },
    { label: "충전 자리를 덮음", value: `충전하는 자리를 ${josa(what, "으로", "로")} 덮음`, applies: true, open: true, expected: "충전하러 돌아갈 수 있는지 기록해 PM에게 확인한다" },
    { label: "지움", value: `그린 ${josa(what, "을", "를")} 지움`, applies: false, expected: "다음부터 그곳도 한다" },
  ] };
}

/** "예약한 시간에 자동으로 청소를 시작한다" */
function bookedStart(text: string): Situations | undefined {
  const m = text.match(/예약한\s*(?:시간|시각|때)에\s*(?:맞춰\s*)?(?:자동으로\s*|저절로\s*)?([가-힣]+(?: [가-힣]+)?)[을를이가]\s*(?:시작|실행)/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `예약한 ${what}`, ask: `예약한 시간에 전원이 꺼져 있어 ${josa(what, "을", "를")} 시작하지 못하면`, points: [
    { label: "예약한 시간", value: "예약한 시간이 됨", applies: true, expected: `${josa(what, "이", "가")} 한 번만 시작된다` },
    { label: "이미 하는 중", value: `직접 시작한 ${josa(what, "이", "가")} 끝나지 않았는데 예약한 시간이 됨`, applies: true, expected: "하던 것이 처음부터 다시 시작되지 않는다" },
    { label: "휴대폰이 꺼짐", value: "예약한 뒤 휴대폰을 꺼 둠", applies: true, expected: "휴대폰과 상관없이 예약한 시간에 시작된다" },
    { label: "예약을 끔", value: "예약한 시간 1분 전에 예약을 끔", applies: false, expected: "시작되지 않는다" },
    { label: "예약을 바꿈", value: "8시 예약을 9시로 바꿈", applies: true, expected: "8시에는 시작되지 않고 9시에 한 번만 시작된다" },
  ] };
}

/** "먼지통이 가득 차면 알림을 보낸다" */
function whenFull(text: string): Situations | undefined {
  const m = text.match(/([가-힣]*(?:통|함|탱크|봉투|팩))[이가]\s*(?:가득|꽉|다)\s*(?:차|찼으)면\s+[^."]*(?:알림|알려|안내)/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${what} 가득 참`, ask: `${josa(what, "이", "가")} 가득 찬 채로 다시 시작하면`, points: [
    { label: "가득 참", value: `${josa(what, "이", "가")} 가득 참`, applies: true, expected: "알림이 온다" },
    { label: "절반", value: `${josa(what, "이", "가")} 절반쯤 참`, applies: false, expected: "알림이 오지 않는다" },
    { label: "비움", value: `알림을 받고 ${josa(what, "을", "를")} 비움`, applies: false, expected: "가득 찼다는 표시가 사라진다" },
    { label: "비우지 않음", value: `알림을 받고도 ${josa(what, "을", "를")} 비우지 않은 채 하루`, applies: true, expected: "같은 알림이 몇 분마다 되풀이되지 않는다" },
    { label: "빠져 있음", value: `${josa(what, "을", "를")} 빼 둔 채 시작`, applies: false, expected: "빠져 있다는 것을 알 수 있다. 가득 찼다고 나오지 않는다" },
  ] };
}

/** "바퀴가 걸리면 멈추고 도움을 요청한다" */
function stuckHelp(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[이가]\s*(걸리|끼이|끼|엉키|막히)면\s+(?:바로\s*|즉시\s*)?멈추고\s+[^."]*(?:요청|알린|알려|알림|부른)/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const what = m[1];
  const did = { 걸리: "걸림", 끼이: "끼임", 끼: "낌", 엉키: "엉킴", 막히: "막힘" }[m[2]]!;
  return { axis: "경계값", note: `${what} ${did}`, ask: `멈춘 뒤 도와주는 사람이 없으면`, points: [
    { label: did, value: `${josa(what, "이", "가")} ${did}`, applies: true, expected: "3초 안에 멈추고, 어디에서 멈췄는지 알 수 있다" },
    { label: "앱을 안 봄", value: `휴대폰 화면이 꺼진 상태에서 ${josa(what, "이", "가")} ${did}`, applies: true, expected: "휴대폰 알림이나 소리로 알 수 있다" },
    { label: "풀어 줌", value: `풀어 준 뒤 다시 시작`, applies: true, expected: "멈춘 자리부터 이어진다. 멈췄다는 표시가 사라진다" },
    { label: "잠깐", value: `${josa(what, "이", "가")} 1초쯤 ${did.replace(/임$|낌$|림$|킴$|힘$/, (x) => ({ 임: "였", 낌: "꼈", 림: "렸", 킴: "켰", 힘: "혔" })[x]!)}다가 스스로 빠짐`, applies: false, expected: "멈추지 않고 계속한다" },
    { label: "오래 둠", value: "멈춘 채로 30분", applies: true, expected: "모터가 계속 돌지 않고, 도와 달라는 표시가 남아 있다" },
  ] };
}

/** "방마다 흡입력을 다르게 정할 수 있다" */
function eachOwn(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)마다\s+([가-힣]+(?: [가-힣]+)?)[을를]\s*(?:다르게|따로)\s*(?:정할|설정할|고를|지정할)\s*수 있/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const [, where, what] = m;
  return { axis: "경계값", note: `${where}마다 다른 ${what}`, ask: `${josa(what, "을", "를")} 정하지 않은 ${josa(where, "은", "는")}`, points: [
    { label: "둘을 다르게", value: `서로 다른 ${where} 둘의 ${josa(what, "을", "를")} 다르게 정함`, applies: true, expected: `각각 정한 ${josa(what, "으로", "로")} 된다` },
    { label: "하나만 바꿈", value: `${where} 하나의 ${what}만 바꿈`, applies: true, expected: `다른 ${where}의 ${josa(what, "은", "는")} 그대로다` },
    { label: "정하지 않음", value: `${josa(what, "을", "를")} 정하지 않은 ${where}`, applies: false, open: true, expected: `어떤 ${josa(what, "으로", "로")} 되는지 기록해 PM에게 확인한다` },
    { label: "이름을 바꿈", value: `${where}의 이름을 바꿈`, applies: true, expected: `정해 둔 ${josa(what, "이", "가")} 남아 있다` },
    { label: "다시 켬", value: "앱을 껐다가 다시 켬", applies: true, expected: `정해 둔 ${josa(what, "이", "가")} 그대로 보인다` },
  ] };
}

/** "가족을 초대해 함께 조작할 수 있다" */
function inviteOthers(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[을를]\s*초대해서?\s*(?:함께|같이)\s*([가-힣]+)할 수 있/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const [, who, act] = m;
  return { axis: "정상", note: `${who} 초대`, ask: `초대받은 ${josa(who, "이", "가")} 할 수 없는 일이 있는지에 따라`, points: [
    { label: "수락", value: `초대받은 ${josa(who, "이", "가")} 수락함`, applies: true, expected: `함께 ${act}할 수 있다` },
    { label: "수락하기 전", value: `초대받은 ${josa(who, "이", "가")} 아직 답하지 않음`, applies: false, expected: `${act}할 수 없고, 초대한 사람은 기다리는 중이라는 것을 알 수 있다` },
    { label: "동시에", value: `두 사람이 1초 안에 서로 다른 것을 ${act}함`, applies: true, expected: "나중 것으로 정해지고, 두 사람의 화면이 같아진다" },
    { label: "내보냄", value: `초대한 ${josa(who, "을", "를")} 내보냄`, applies: false, expected: `그 사람은 보던 화면에서도 더 ${act}할 수 없다` },
    { label: "두 번 초대", value: `이미 함께하는 ${josa(who, "을", "를")} 다시 초대함`, applies: false, expected: "둘로 늘지 않고, 이미 함께하고 있다는 것을 알 수 있다" },
  ] };
}

/** "필터를 갈 때가 되면 알려 준다" */
function dueToChange(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[을를]\s*(갈|교체할|바꿀|청소할|점검할)\s*때가\s*(?:되|됐으)면\s+[^."]*(?:알려|알림|알린|안내|표시)/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const [, what, act] = m;
  const done = { 갈: "간", 교체할: "교체한", 바꿀: "바꾼", 청소할: "청소한", 점검할: "점검한" }[act]!;
  return { axis: "경계값", note: `${what} ${act} 때`, ask: `${josa(what, "을", "를")} ${act} 때를 날짜로 세는지 쓴 시간으로 세는지에 따라`, points: [
    { label: "되기 전", value: `${josa(what, "을", "를")} ${act} 때가 되기 하루 전`, applies: false, expected: "알리지 않는다" },
    { label: "됨", value: `${josa(what, "을", "를")} ${act} 때가 됨`, applies: true, expected: "알려 주고, 무엇을 해야 하는지 알 수 있다" },
    { label: "하고 나서", value: `${josa(what, "을", "를")} ${done} 뒤 했다고 표시함`, applies: false, expected: "알림이 사라지고 처음부터 다시 센다" },
    { label: "표시하지 않음", value: `${josa(what, "을", "를")} ${done} 뒤 표시하지 않음`, applies: true, open: true, expected: "계속 알리는지 기록해 PM에게 확인한다" },
    { label: "미룸", value: "알림을 닫고 하지 않음", applies: true, expected: "잊지 않게 다시 알려 주되, 쓸 때마다 막지는 않는다" },
  ] };
}

/** "즐겨찾기한 정류장이 맨 위에 나온다" */
function markedFirst(text: string): Situations | undefined {
  const m = text.match(/(즐겨찾기한|별표한|찜한|고정한)\s+([가-힣]+)[이가은는]\s*(?:목록(?:의)?\s*)?(맨 위|가장 위|맨 앞|먼저)(?:에|로)?\s*(?:나온|보인|표시|온)/);
  if (!m || /"/.test(text)) return undefined;
  const [, how, what, place] = m;
  const mark = how.replace(/한$/, "");
  return { axis: "경계값", note: `${how} ${what} ${place}`, ask: `${how} ${josa(what, "이", "가")} 여럿일 때 그 안의 순서는 무엇으로 정하는지에 따라`, points: [
    { label: "하나", value: `목록 가운데의 ${what} 하나를 ${mark}`, applies: true, expected: `그 ${josa(what, "이", "가")} ${place}${/(위|앞)$/.test(place) ? "에" : ""} 나온다. 나머지 순서는 그대로다` },
    { label: "여럿", value: `${what} 셋을 ${mark}`, applies: true, open: true, expected: "셋이 모두 나머지보다 위에 있고, 셋의 순서를 기록해 PM에게 확인한다" },
    { label: "풀기", value: `${mark}를 풂`.replace(/(기|표)를/, "$1를").replace(/(찜|고정)를/, "$1을"), applies: false, expected: "원래 자리로 돌아간다" },
    { label: "두 번 나옴", value: `${mark}한 ${josa(what, "이", "가")} 있는 목록을 끝까지 내림`, applies: true, expected: `같은 ${josa(what, "이", "가")} 아래에 또 나오지 않는다` },
    { label: "다시 켬", value: "앱을 껐다가 다시 켬", applies: true, expected: "그대로 남아 있다" },
  ] };
}

/** "막차가 지나면 "운행 종료"로 표시한다" */
function lastRun(text: string): Situations | undefined {
  const m = text.match(/(막차|마지막 (?:차|배|버스|열차|편|회차))[가이]\s*(?:지나|끊기|끝나|떠나)면\s+(?:"([^"]+)"|([^."]+))/);
  if (!m) return undefined;
  const what = m[1];
  const act = m[2] ? `"${m[2]}"` : m[3].trim();
  const shows = m[2] ? `${act} 문구가 나온다` : `다음이 일어난다: ${act}`;
  const hides = m[2] ? `${act} 문구가 나오지 않는다` : `다음이 일어나지 않는다: ${act}`;
  return { axis: "경계값", note: `${josa(what, "이", "가")} 지남`, ask: `${josa(what, "이", "가")} 늦어져 시간표보다 늦게 오면`, points: [
    { label: "오기 전", value: `${josa(what, "이", "가")} 오기 1분 전`, applies: false, expected: hides },
    { label: "지난 뒤", value: `${josa(what, "이", "가")} 떠나고 1분 뒤`, applies: true, expected: shows },
    { label: "자정을 넘김", value: `${josa(what, "이", "가")} 자정을 넘겨 0시 20분에 오는 날의 0시 10분`, applies: false, expected: `날짜가 바뀌었어도 아직 끝나지 않았다. ${hides}` },
    { label: "첫차 전", value: "다음 날 첫차가 오기 전 새벽", applies: true, open: true, expected: "첫차 시간을 보여 주는지 기록해 PM에게 확인한다" },
    { label: "첫차 뒤", value: "다음 날 첫차가 다니기 시작함", applies: false, expected: hides },
  ] };
}

/** "버스가 우회하면 우회 안내를 띄운다" */
function changedRoute(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[이가]\s*(우회|결행|지연|운휴)하면\s+[^."]*(?:안내|알림|표시|알려)/) ?? text.match(/([가-힣]+)[이가]\s*(지연|결행|취소)되면\s+[^."]*(?:안내|알림|표시|알려)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, how] = m;
  return { axis: "경계값", note: `${what} ${how}`, points: [
    { label: "시작", value: `보고 있는 ${josa(what, "이", "가")} ${how}하기 시작함`, applies: true, expected: `화면을 다시 열지 않아도 ${josa(how, "을", "를")} 알 수 있다` },
    { label: "다른 것", value: `${how}하지 않는 다른 ${what}`, applies: false, expected: "안내가 나오지 않는다" },
    { label: "영향", value: `${josa(how, "으로", "로")} 들르지 않거나 늦어지는 곳을 보는 사람`, applies: true, expected: "지금 기다리는 곳에 오는지, 얼마나 늦는지 알 수 있다" },
    { label: "끝남", value: `${josa(how, "이", "가")} 끝남`, applies: false, expected: "안내가 사라지고 평소대로 보인다" },
  ] };
}

/** "기념일을 등록하면 7일 전에 알려 준다" */
function noticeAhead(text: string): Situations | undefined {
  const m = text.match(/([가-힣]*(?:일|날))[을를]\s*(?:등록|저장|추가|입력)하면\s+(\d+)일\s*전에\s*(?:알려|알린|알림|안내)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  const n = Number(m[2]);
  if (n < 2) return undefined;
  return { axis: "경계값", note: `${what} ${n}일 전`, ask: `${what}까지 ${n}일이 남지 않은 때 등록하면`, points: [
    { label: `${n + 1}일 전`, value: `${what} ${n + 1}일 전`, applies: false, expected: "아직 알리지 않는다" },
    { label: `${n}일 전`, value: `${what} ${n}일 전`, applies: true, expected: "한 번만 알린다. 어느 날인지 알 수 있다" },
    { label: "이미 가까움", value: `${n - 1}일 뒤인 ${josa(what, "을", "를")} 오늘 등록`, applies: true, open: true, expected: "바로 알리는지, 알리지 않는지 기록해 PM에게 확인한다" },
    { label: "다음 해", value: `지난 ${josa(what, "을", "를")} 그대로 두고 한 해가 지남`, applies: true, open: true, expected: "다음 해에도 알리는지 기록해 PM에게 확인한다" },
    { label: "바꾸거나 지움", value: `알림이 오기 전에 ${josa(what, "을", "를")} 지움`, applies: false, expected: "지운 날에 대한 알림이 오지 않는다" },
  ] };
}

/** "받는 사람이 없으면 문 앞에 두고 사진을 보낸다" */
function leftAtDoor(text: string): Situations | undefined {
  const m = text.match(/(받는 사람|받을 사람|수령인|고객|집에 사람)[이가은]\s*없으면\s+([가-힣]+(?: 앞)?)에\s*(?:두고|맡기고|놓고)\s+([^."]*)/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const [, who, place, then] = m;
  return { axis: "경계값", note: `${who} 없음`, ask: `${place}에 두지 말아 달라고 적은 주문이면`, points: [
    { label: "없음", value: `${josa(who, "이", "가")} 없음`, applies: true, expected: `${place}에 두고, 다음이 일어난다: ${then.trim()}` },
    { label: "있음", value: `${josa(who, "이", "가")} 있음`, applies: false, expected: `${place}에 두지 않고 직접 건넨다` },
    { label: "사진이 안 올라감", value: "인터넷이 끊겨 사진을 보내지 못함", applies: true, expected: "다시 이어지면 보내진다. 보내지 않은 채 끝난 것으로 나오지 않는다" },
    { label: "다른 집", value: `다른 집 ${place}에 둔 사진을 보냄`, applies: true, expected: "받는 사람이 어디인지 알아보고 연락할 방법이 있다" },
    { label: "없어짐", value: `${place}에 둔 뒤 없어졌다고 함`, applies: true, open: true, expected: "언제 어디에 두었는지 남아 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "보내는 사람 이름을 숨길 수 있다" */
function hideWho(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+(?: [가-힣]+){0,3}?)[을를]\s*(?:숨길|감출|비공개로 할|가릴)\s*수 있/);
  if (!m || /"/.test(text) || !/(이름|번호|연락처|주소|프로필|금액|가격|나이|사진)$/.test(m[1])) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${what} 숨기기`, ask: `숨긴 ${josa(what, "을", "를")} 상대가 물어보면`, points: [
    { label: "숨김", value: `${josa(what, "을", "를")} 숨김`, applies: true, expected: "상대의 화면에서 보이지 않는다" },
    { label: "다른 곳", value: `${josa(what, "을", "를")} 숨기고 문자, 알림, 영수증, 인쇄물을 확인`, applies: true, expected: "어디에도 나오지 않는다" },
    { label: "내 화면", value: `${josa(what, "을", "를")} 숨긴 뒤 내 내역을 엶`, applies: false, expected: "나에게는 보이고, 숨긴 상태라는 것을 알 수 있다" },
    { label: "숨기지 않음", value: "아무것도 고르지 않음", applies: false, open: true, expected: "처음부터 숨겨지는지 보이는지 기록해 PM에게 확인한다" },
    { label: "나중에 바꿈", value: `이미 보낸 뒤 ${josa(what, "을", "를")} 숨김`, applies: true, open: true, expected: "바꿀 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "품절된 꽃은 비슷한 꽃으로 바꿔 보낸다" */
function swapSoldOut(text: string): Situations | undefined {
  const m = text.match(/(품절된|재고가 없는|떨어진)\s+([가-힣]+)[은는이가]\s+(비슷한|다른|대체)\s+[가-힣]+(?:으로|로)\s*(?:바꿔|바꾸어|대신|대체)/);
  if (!m || /"/.test(text)) return undefined;
  const [, gone, what] = m;
  return { axis: "경계값", note: `${gone} ${what} 바꾸기`, ask: `바꾸기를 원하지 않는 사람은`, points: [
    { label: "품절", value: `주문한 뒤 ${josa(what, "이", "가")} 품절됨`, applies: true, expected: "무엇으로 바뀌는지 보내기 전에 알 수 있다" },
    { label: "더 비쌈", value: `바꿔 보낼 ${josa(what, "이", "가")} 더 비쌈`, applies: true, expected: "돈을 더 받지 않는다" },
    { label: "더 쌈", value: `바꿔 보낼 ${josa(what, "이", "가")} 더 쌈`, applies: true, open: true, expected: "차액을 돌려주는지 기록해 PM에게 확인한다" },
    { label: "바꿀 것도 없음", value: `비슷한 ${what}도 모두 품절`, applies: false, expected: "보내지 못한다는 것과 돈을 돌려받는 방법을 알 수 있다" },
    { label: "품절 아님", value: `${josa(what, "이", "가")} 1개 남음`, applies: false, expected: "바꾸지 않고 주문한 것을 보낸다" },
  ] };
}

/** "이용 시간이 10분 남으면 알림을 보낸다" */
function almostOver(text: string): Situations | undefined {
  const m = text.match(/([가-힣]*\s?(?:시간|기간))[이가]\s*(\d+)\s*(분|시간|일)\s*(?:이\s*)?남으면\s+[^."]*(?:알림|알려|알린|안내)/);
  if (!m || /"/.test(text) || Number(m[2]) < 2) return undefined;
  const [, what, n, unit] = m;
  const has = josa(what.trim(), "이", "가");
  return { axis: "경계값", note: `${what.trim()} ${n}${unit} 남음`, ask: `${what.trim()}을 늘린 뒤 다시 ${n}${unit}이 남으면`, points: [
    { label: "하나 전", value: `${has} ${Number(n) + 1}${unit} 남음`, applies: false, expected: "아직 알리지 않는다" },
    { label: "남음", value: `${has} ${n}${unit} 남음`, applies: true, expected: "한 번만 알린다" },
    { label: "처음부터 짧음", value: `처음부터 ${n}${unit}보다 짧게 이용하기 시작함`, applies: true, open: true, expected: "시작하자마자 알리는지, 알리지 않는지 기록해 PM에게 확인한다" },
    { label: "먼저 끝냄", value: `${n}${unit}이 남기 전에 이용을 끝냄`, applies: false, expected: "끝낸 뒤에 알림이 오지 않는다" },
    { label: "앱을 닫음", value: `앱을 닫아 둔 채 ${has} ${n}${unit} 남음`, applies: true, expected: "앱을 켜지 않아도 알림이 온다" },
  ] };
}

/** "다음 예약이 있으면 연장할 수 없다" */
function nextBooked(text: string): Situations | undefined {
  const m = text.match(/(다음|뒤에|이어지는)\s*(예약|대여|수업|일정)[이가]\s*(?:있으면|잡혀 있으면)\s+([가-힣]+)할 수 없/);
  if (!m || /"/.test(text)) return undefined;
  const [, , what, act] = m;
  return { axis: "경계값", note: `다음 ${what} 있음`, ask: `비는 시간만큼만 ${act}하려 하면`, points: [
    { label: "바로 뒤", value: `내 시간이 끝나자마자 시작하는 ${josa(what, "이", "가")} 있음`, applies: true, expected: `${josa(act, "이", "가")} 막히고, 까닭을 알 수 있다` },
    { label: "없음", value: `뒤에 ${josa(what, "이", "가")} 없음`, applies: false, expected: `${act}된다` },
    { label: "사이가 빔", value: `${josa(what, "이", "가")} 1시간 뒤에 시작함`, applies: true, open: true, expected: "1시간만 되는지, 아예 막히는지 기록해 PM에게 확인한다" },
    { label: "그 사이에 생김", value: `${act} 화면을 연 사이에 다른 사람이 ${josa(what, "을", "를")} 잡음`, applies: true, expected: "막히고, 돈이 빠지지 않는다" },
    { label: "취소됨", value: `뒤의 ${josa(what, "이", "가")} 취소됨`, applies: false, expected: `${act}할 수 있게 바뀐다` },
  ] };
}

/** "남은 좌석을 실시간으로 보여 준다" */
function liveCount(text: string): Situations | undefined {
  const m = text.match(/((?:남은|빈|비어 있는)\s+[가-힣]+(?: 수)?)[을를이가]\s*(?:실시간|바로바로)(?:으로)?\s*(?:보여|표시|나온|알려|확인)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${what} 실시간`, ask: `실시간이 몇 초 안을 뜻하는지에 따라`, points: [
    { label: "줄어듦", value: `화면을 연 채로 다른 사람이 하나를 가져감`, applies: true, expected: `새로 고치지 않아도 ${josa(what, "이", "가")} 줄어든다` },
    { label: "늘어남", value: `화면을 연 채로 다른 사람이 하나를 내놓음`, applies: true, expected: `새로 고치지 않아도 ${josa(what, "이", "가")} 늘어난다` },
    { label: "하나 남음", value: "마지막 하나를 두 사람이 거의 동시에 고름", applies: true, expected: "한 사람만 잡히고, 다른 사람은 이미 나갔다는 것을 알 수 있다" },
    { label: "인터넷 끊김", value: "화면을 연 채로 인터넷이 끊김", applies: false, expected: "오래된 숫자를 지금 것처럼 보여 주지 않는다" },
    { label: "돌아옴", value: "다른 앱을 10분 쓰고 돌아옴", applies: true, expected: "돌아오자마자 지금 숫자로 바뀐다" },
  ] };
}

/** "입구에서 QR 코드를 찍으면 문이 열린다" */
function scanToOpen(text: string): Situations | undefined {
  const m = text.match(/(QR ?코드|QR|바코드|카드|출입증)[을를]\s*(?:찍으면|대면|스캔하면|갖다 대면)\s+([가-힣]*(?:문|게이트|차단기))[이가]\s*열/i);
  if (!m || /"/.test(text)) return undefined;
  const [, key, gate] = m;
  return { axis: "경계값", note: `${josa(key, "으로", "로")} ${gate} 열기`, ask: `${josa(gate, "이", "가")} 열린 사이에 다른 사람이 따라 들어오면`, points: [
    { label: "쓸 수 있음", value: `지금 쓸 수 있는 ${josa(key, "을", "를")} 찍음`, applies: true, expected: `${josa(gate, "이", "가")} 열린다` },
    { label: "끝남", value: `이용 시간이 끝난 ${josa(key, "을", "를")} 찍음`, applies: false, expected: `열리지 않고 까닭을 알 수 있다` },
    { label: "둘이 함께", value: `같은 ${josa(key, "을", "를")} 두 사람이 이어서 찍음`, applies: true, open: true, expected: "두 번째 사람도 들어가는지 기록해 PM에게 확인한다" },
    { label: "나갈 때", value: `안에서 나가면서 ${josa(key, "을", "를")} 찍지 않음`, applies: false, expected: "급할 때 나가지 못하는 일이 없다" },
    { label: "인터넷 끊김", value: `인터넷이 끊긴 채 ${josa(key, "을", "를")} 찍음`, applies: true, expected: "들어갈 다른 방법을 알 수 있다" },
  ] };
}

/** "음료를 제외한 음식은 먹을 수 없다" */
function allBut(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]{1,12}?)[을를]\s*(?:제외한|뺀)\s+(?:모든\s+|다른\s+)?([가-힣 ]{1,12}?)[은는]\s+(?:[가-힣]+에\s+)?([가-힣 ]{1,14}?)(?:을 |를 )?(?:할 )?수 없다?\.?$/);
  if (!m || /"/.test(text)) return undefined;
  const [, free, rest] = m;
  return { axis: "경계값", note: `${free}만 됨`, ask: `${free}인지 ${rest}인지 헷갈리는 것은`, points: [
    { label: "되는 것", value: free, applies: false, expected: "막히지 않는다" },
    { label: "안 되는 것", value: `${josa(free, "이", "가")} 아닌 ${rest}`, applies: true, expected: "막히고, 무엇이 안 되는지 알 수 있다" },
    { label: "함께", value: `${josa(free, "과", "와")} 다른 ${josa(rest, "을", "를")} 함께`, applies: true, expected: "안 되는 것이 섞여 있음을 알 수 있다" },
    { label: "헷갈리는 것", value: `${free}인지 아닌지 헷갈리는 것`, applies: true, open: true, expected: "어느 쪽으로 보는지 기록해 PM에게 확인한다" },
  ] };
}

/** "일정을 함께 여행하는 사람과 공유할 수 있다" */
function shareWith(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[을를]\s*(?:함께 [가-힣]+(?:하는|한)\s*)?(?:다른\s*)?(사람|친구|가족|동료|팀원|일행)(?:들)?(?:과|와|에게)\s*(?:함께\s*)?공유할 수 있/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${what} 공유`, ask: `공유받은 사람이 ${josa(what, "을", "를")} 고칠 수 있는지에 따라`, points: [
    { label: "받은 사람", value: `공유받은 사람이 ${josa(what, "을", "를")} 엶`, applies: true, expected: "내가 보는 것과 같은 내용이 나온다" },
    { label: "받지 않은 사람", value: `공유받지 않은 사람이 ${what} 주소를 엶`, applies: false, expected: "내용이 나오지 않는다" },
    { label: "고친 뒤", value: `공유한 뒤 내가 ${josa(what, "을", "를")} 고침`, applies: true, expected: "받은 사람에게도 고친 내용이 나온다" },
    { label: "함께 고침", value: "두 사람이 같은 곳을 거의 동시에 고침", applies: true, expected: "한쪽이 쓴 것이 말없이 사라지지 않는다" },
    { label: "그만 공유", value: "한 사람을 공유에서 뺌", applies: false, expected: "그 사람은 더는 볼 수 없고, 다른 사람은 그대로 볼 수 있다" },
  ] };
}

/** "경비를 사람 수로 나누어 정산한다" */
function splitBill(text: string): Situations | undefined {
  const m = text.match(/([가-힣]*(?:비|비용|금액|값|요금|회비))[을를]\s*(?:사람 ?수|인원 ?수|인원|머릿수)(?:로|으로|만큼|대로)\s*(?:똑같이\s*)?나[누눠]/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${what} 나누기`, ask: `나누어떨어지지 않는 1원은 누가 내는지에 따라`, points: [
    { label: "나누어떨어짐", value: "30,000원을 3명이 나눔", applies: true, expected: "한 사람에 10,000원이다" },
    { label: "나누어떨어지지 않음", value: "10,000원을 3명이 나눔", applies: true, expected: "세 사람이 낼 돈을 더하면 10,000원이다. 1원이 사라지지 않는다" },
    { label: "한 사람", value: `혼자 쓴 ${what}`, applies: false, expected: "나누지 않고 전액이다" },
    { label: "빠진 사람", value: "3명 중 1명은 쓰지 않은 것을 나눔", applies: true, open: true, expected: "그 사람을 뺄 수 있는지 기록해 PM에게 확인한다" },
    { label: "나중에 바뀜", value: `정산을 마친 뒤 ${josa(what, "을", "를")} 고침`, applies: true, expected: "낼 돈이 다시 계산되고, 이미 보낸 돈과의 차이를 알 수 있다" },
  ] };
}

/** "여러 통화로 적은 경비를 원화로 합쳐 보여 준다" */
function manyCurrencies(text: string): Situations | undefined {
  const m = text.match(/(?:여러|다른|각기 다른|외국)\s*(?:나라\s*)?(?:통화|화폐|돈)[^."]*?(원화|달러|기준 통화|한 통화)(?:로|으로)\s*(?:바꿔|합쳐|환산|합산|계산|모아)/);
  if (!m || /"/.test(text)) return undefined;
  const to = m[1];
  return { axis: "경계값", note: `${to}로 합치기`, ask: `환율은 어느 날의 것을 쓰는지에 따라`, points: [
    { label: "섞임", value: `${to}, 엔, 유로로 하나씩 적음`, applies: true, expected: "저마다 바꾼 값을 더한 합계와 같다" },
    { label: "같은 돈", value: `${to}로만 적음`, applies: false, expected: "환율을 곱하지 않고 그대로 더한다" },
    { label: "소수가 없는 돈", value: "1,000엔과 10.55유로", applies: true, expected: "엔에 소수점이 붙지 않고, 유로의 소수점 아래가 잘리지 않는다" },
    { label: "환율이 바뀜", value: "적은 다음 날 환율이 바뀜", applies: true, open: true, expected: "어제 적은 것의 합계가 달라지는지 기록해 PM에게 확인한다" },
    { label: "환율을 못 받음", value: "인터넷이 끊긴 채 합계를 봄", applies: true, expected: "언제 환율로 계산했는지 알 수 있다. 0원으로 나오지 않는다" },
  ] };
}

/** "인터넷이 없어도 저장한 일정을 볼 수 있다" */
function offlineView(text: string): Situations | undefined {
  const m = text.match(/(?:인터넷|네트워크|데이터|와이파이)[이가](?:\s*연결)?\s*(?:없어도|끊겨도|안 돼도|되지 않아도)\s+(?:미리\s*)?(저장한|내려받은|받아 둔|담아 둔)\s+([가-힣]+)[을를]\s*(?:볼|읽을|들을|열)\s*수 있/);
  if (!m || /"/.test(text)) return undefined;
  const [, how, what] = m;
  return { axis: "경계값", note: `인터넷 없이 ${what} 보기`, ask: `인터넷 없이 고친 ${josa(what, "은", "는")}`, points: [
    { label: "저장한 것", value: `비행기 모드에서 ${how} ${josa(what, "을", "를")} 엶`, applies: true, expected: "열린다. 사진과 지도도 함께 나오는지 기록한다" },
    { label: "저장하지 않은 것", value: `비행기 모드에서 저장하지 않은 ${josa(what, "을", "를")} 엶`, applies: false, expected: "인터넷이 있어야 볼 수 있다는 것을 알 수 있다" },
    { label: "앱을 새로 켬", value: "비행기 모드에서 앱을 껐다 켬", applies: true, expected: "로그인 화면에서 막히지 않고 열린다" },
    { label: "오래된 것", value: `${how} 뒤 다른 기기에서 고친 ${josa(what, "을", "를")} 인터넷 없이 엶`, applies: true, expected: "언제 저장한 것인지 알 수 있다" },
    { label: "다시 이어짐", value: "인터넷이 다시 이어짐", applies: true, expected: "최신 내용으로 바뀐다" },
  ] };
}

/** "항공편이 지연되면 뒤의 일정을 뒤로 미룬다" */
function pushBack(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[이가]\s*(지연되|늦어지|밀리|길어지)면\s+(?:그\s*)?(?:뒤의?|다음|이후|나머지)\s+([가-힣]+)[을를도]\s*(?:모두\s*|자동으로\s*|함께\s*)*(?:뒤로\s*)?(?:미룬|미뤄|늦춘|옮긴|조정)/);
  if (!m || /"/.test(text)) return undefined;
  const [, first, how, next] = m;
  const late = { 지연되: "지연됨", 늦어지: "늦어짐", 밀리: "밀림", 길어지: "길어짐" }[how];
  return { axis: "경계값", note: `${next} 미루기`, ask: `예약해 둔 ${next}처럼 시간을 바꿀 수 없는 것은`, points: [
    { label: "조금 늦음", value: `${josa(first, "이", "가")} 1시간 ${late}`, applies: true, expected: `뒤의 ${josa(next, "이", "가")} 모두 1시간씩 밀리고, 순서와 간격은 그대로다` },
    { label: "앞의 것", value: `${josa(first, "이", "가")} ${late}. 그 앞의 ${next} 확인`, applies: false, expected: "시간이 바뀌지 않는다" },
    { label: "하루를 넘김", value: `밀린 ${josa(next, "이", "가")} 자정을 넘김`, applies: true, expected: "다음 날로 넘어가고, 다음 날의 것과 겹치면 알 수 있다" },
    { label: "다시 제시간", value: `${first} 시간이 원래대로 돌아옴`, applies: false, open: true, expected: "밀린 것도 돌아오는지 기록해 PM에게 확인한다" },
    { label: "손으로 바꾼 것", value: `내가 시간을 고쳐 둔 ${next}`, applies: true, expected: "말없이 덮어쓰지 않는다" },
  ] };
}

/** "경보는 담당자가 확인을 눌러야 꺼진다" */
function mustPress(text: string): Situations | undefined {
  const m = text.match(/(경보|알람|알림|경고음|벨)[은는이가]\s+(?:([가-힣]+)[이가]\s+)?([가-힣 ]{1,8})[을를]\s*(?:눌러야|해야)(?:만)?\s*(?:꺼진|멈춘|사라진|그친)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, who, button] = m;
  return { axis: "경계값", note: `${what} 끄기`, ask: `아무도 ${josa(button, "을", "를")} 누르지 않으면`, points: [
    { label: "누름", value: `${button} 누름`, applies: true, expected: `${josa(what, "이", "가")} 꺼지고, 누가 언제 껐는지 남는다` },
    { label: "누르지 않음", value: `${josa(button, "을", "를")} 누르지 않고 10분 기다림`, applies: false, expected: "저절로 꺼지지 않는다" },
    { label: "원인이 사라짐", value: `${josa(button, "을", "를")} 누르기 전에 원인이 사라짐`, applies: false, open: true, expected: "그래도 계속 울리는지 기록해 PM에게 확인한다" },
    { label: "원인이 남음", value: `${josa(button, "을", "를")} 눌렀는데 원인이 그대로임`, applies: true, open: true, expected: "다시 울리는 때를 기록해 PM에게 확인한다" },
    { label: "다른 화면", value: "다른 화면을 보고 있거나 화면이 꺼져 있음", applies: false, expected: `소리가 들리고, 어디에서 ${josa(button, "을", "를")} 누르는지 알 수 있다` },
    { label: "다른 사람", value: `${who ?? "담당자"}가 아닌 사람이 ${josa(button, "을", "를")} 누름`.replace(/([가-힣]+)가 아닌/, (_, w: string) => `${josa(w, "이", "가")} 아닌`), applies: false, expected: "꺼지지 않고 까닭을 알 수 있다" },
  ] };
}

/** "설비를 정지하려면 두 사람이 승인해야 한다" */
function twoApprove(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[을를]\s*([가-힣]+)하려면\s+(두|세|2|3)\s*(?:사람|명)(?:이|의)?\s*(?:모두\s*)?(승인|동의|확인|허락)[을를]?\s*(?:해야|받아야)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, act, n, ok] = m;
  const all = n === "3" || n === "세" ? "세" : "두";
  return { axis: "경계값", note: `${all} 사람 ${ok}`, ask: `${josa(ok, "을", "를")} 기다리다 시간이 오래 지나면`, points: [
    { label: "모두", value: `${all} 사람이 모두 ${ok}`, applies: true, expected: `${josa(what, "이", "가")} ${act}된다. 누가 ${ok}했는지 남는다` },
    { label: "한 명 모자람", value: `한 명이 모자라게 ${ok}`, applies: false, expected: `${act}되지 않고, 몇 명을 더 기다리는지 알 수 있다` },
    { label: "같은 사람", value: `한 사람이 ${josa(ok, "을", "를")} 여러 번 누름`, applies: false, expected: "한 명으로 센다" },
    { label: "한 명이 거절", value: `한 명은 ${ok}, 한 명은 거절`, applies: false, expected: `${act}되지 않고, 모두에게 거절된 것을 알린다` },
    { label: "요청한 사람", value: `요청한 사람이 스스로 ${ok}`, applies: true, open: true, expected: "한 명으로 세는지 기록해 PM에게 확인한다" },
  ] };
}

/** "같은 경보가 1분 안에 반복되면 하나로 묶는다" */
function groupRepeat(text: string): Situations | undefined {
  const m = text.match(/같은\s+([가-힣]+)[이가]\s*(\d+)\s*(초|분|시간)\s*(?:안에|이내에|내에)\s*(?:여러 번\s*|다시\s*|또\s*)?(?:반복되|나오|오|생기|울리|발생하)면\s+[^."]*(?:하나로|한 번만|한 건으로|묶)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, num, unit] = m;
  const n = Number(num) * (unit === "시간" ? 3600 : unit === "분" ? 60 : 1);
  const at = (s: number) => (s % 3600 === 0 ? `${s / 3600}시간` : s % 60 === 0 ? `${s / 60}분` : s < 120 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`);
  return { axis: "경계값", note: `같은 ${what} 묶기`, ask: `${at(n)} 안에 계속 이어지면 언제까지 묶는지에 따라`, points: [
    { label: "바로 전", value: `같은 ${josa(what, "이", "가")} ${at(n - 1)} 뒤에 또 나옴`, applies: true, expected: "하나로 묶이고, 몇 번 나왔는지 알 수 있다" },
    { label: "바로 뒤", value: `같은 ${josa(what, "이", "가")} ${at(n + 1)} 뒤에 또 나옴`, applies: false, expected: "묶이지 않고 새로 나온다" },
    { label: "계속 이어짐", value: `같은 ${josa(what, "이", "가")} ${at(Math.max(1, Math.round(n / 2)))}마다 열 번 나옴`, applies: true, open: true, expected: "열 번이 모두 묶이는지, 중간에 새로 나오는지 기록해 PM에게 확인한다" },
    { label: "다른 것", value: `다른 곳에서 같은 ${josa(what, "이", "가")} 나옴`, applies: false, expected: "서로 묶이지 않는다" },
    { label: "끈 뒤", value: `${josa(what, "을", "를")} 확인하고 끈 뒤 바로 또 나옴`, applies: false, expected: "묶여서 놓치지 않고 다시 알 수 있다" },
  ] };
}

/** "점검 중인 설비는 경보를 울리지 않는다" */
function quietWhile(text: string): Situations | undefined {
  const m = text.match(/(점검|정비|수리|휴무|휴식|공사) 중인\s+([가-힣]+)[은는에]\s*(?:서는\s*)?([가-힣]+)[을를이가]\s*(?:울리|보내|알리|띄우|오)지 않는다/);
  if (!m || /"/.test(text)) return undefined;
  const [, state, what, alarm] = m;
  return { axis: "경계값", note: `${state} 중인 ${what}`, ask: `${state} 중에 정말 위험한 일이 생기면`, points: [
    { label: "하는 중", value: `${state} 중인 ${what}에서 ${alarm} 조건이 됨`, applies: false, expected: `${josa(alarm, "이", "가")} 나오지 않는다. 기록은 남는다` },
    { label: "다른 것", value: `${state} 중이 아닌 ${what}에서 같은 조건이 됨`, applies: true, expected: `${josa(alarm, "이", "가")} 나온다` },
    { label: "끝난 뒤에도 그대로", value: `조건이 남은 채 ${josa(state, "을", "를")} 끝냄`, applies: true, expected: `${josa(alarm, "이", "가")} 바로 나온다` },
    { label: "끝내는 것을 잊음", value: `${josa(state, "을", "를")} 끝내지 않고 하루가 지남`, applies: false, expected: `아직 ${state} 중이라는 것을 알 수 있다` },
  ] };
}

/** "하루 생산량을 자정에 집계한다" */
function dayTotal(text: string): Situations | undefined {
  const m = text.match(/(?:하루|일일|그날)\s*(?:의\s*)?([가-힣]+)[을를]\s*(?:매일\s*)?(자정|밤 12시|0시|00:00)에\s*(?:집계|합산|합친|모아|정산|마감)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `하루 ${what}`, ask: `집계한 뒤에 늦게 들어온 값은`, points: [
    { label: "자정 바로 전", value: "23:59:59에 하나 늘어남", applies: true, expected: "그날 것에 들어간다" },
    { label: "자정", value: "00:00:00에 하나 늘어남", applies: false, expected: "다음 날 것에 들어간다. 두 날에 모두 세지 않는다" },
    { label: "꺼져 있었음", value: "자정에 컴퓨터가 꺼져 있다가 아침에 켜짐", applies: true, expected: "지난날 것이 빠지지 않고 집계된다" },
    { label: "늦게 들어옴", value: "23:50의 값이 00:10에 들어옴", applies: true, open: true, expected: "어느 날 것으로 세는지 기록해 PM에게 확인한다" },
    { label: "없는 날", value: `${josa(what, "이", "가")} 하나도 없는 날`, applies: true, expected: "빈칸이 아니라 0으로 남는다" },
  ] };
}

/** "비상 정지 버튼은 어느 화면에서나 보인다" */
function everyScreen(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+){0,2} (?:버튼|메뉴|표시))[은는이가]\s*(?:어느|어떤|모든)\s*화면에서(?:나|도|든)?\s*(?:항상\s*)?(?:보인|나온|표시|쓸 수|누를 수)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${what} 늘 보임`, points: [
    { label: "화면을 옮김", value: "모든 메뉴를 하나씩 엶", applies: true, expected: "같은 자리에 보인다" },
    { label: "창이 떠 있음", value: "안내 창이 떠 있을 때", applies: true, expected: "가려지지 않고 누를 수 있다" },
    { label: "끝까지 내림", value: "긴 화면을 끝까지 내림", applies: true, expected: "화면과 함께 밀려 사라지지 않는다" },
    { label: "좁은 창", value: "창을 가장 작게 줄임", applies: true, expected: "잘리거나 다른 것과 겹치지 않는다" },
    { label: "오류가 난 화면", value: "불러오기에 실패한 화면이나 불러오는 중인 화면", applies: true, expected: "그때도 보이고 눌린다" },
  ] };
}

/** "시계를 차지 않은 동안에는 걸음 수를 세지 않는다" */
function notWorn(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[을를]\s*(차|끼|착용하|쓰)지 않(?:은|는)\s*(?:동안|때|사이)(?:에는|에|은)?\s+([가-힣 ]{1,12}?)[을를은는]\s*(?:세|재|기록하|측정하)지 않는다/);
  if (!m || /"/.test(text)) return undefined;
  const [, gear, wear, what] = m;
  const on = { 차: "참", 끼: "낌", 착용하: "착용함", 쓰: "씀" }[wear];
  return { axis: "경계값", note: `${gear} 벗은 동안`, ask: `${josa(gear, "을", "를")} 벗은 동안의 빈 시간은 어떻게 보여 주는지에 따라`, points: [
    { label: "벗음", value: `${josa(gear, "을", "를")} 벗어 들고 흔듦`, applies: false, expected: `${josa(what, "이", "가")} 늘지 않는다` },
    { label: "다시 씀", value: `${josa(gear, "을", "를")} 다시 ${on}`, applies: true, expected: "벗기 전의 값에 이어서 늘어난다" },
    { label: "느슨함", value: `${josa(gear, "을", "를")} 느슨하게 ${on}`, applies: true, open: true, expected: "벗은 것으로 보는지 기록해 PM에게 확인한다" },
    { label: "충전 중", value: `${josa(gear, "을", "를")} 충전기에 올려 둠`, applies: false, expected: `${josa(what, "이", "가")} 늘지 않는다` },
  ] };
}

/** "휴대폰과 연결이 끊겨도 기록은 시계에 남는다" */
function keptApart(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)(?:과|와)(?:의)?\s*연결이\s*(?:끊겨도|끊어져도|없어도)\s+([가-힣]+)[은는이가]\s*([가-힣]+)에\s*(?:남는다|남아|저장된다|쌓인다)/);
  if (!m || /"/.test(text)) return undefined;
  const [, phone, what, gear] = m;
  return { axis: "경계값", note: `${phone} 없이 ${what}`, ask: `${gear}의 저장 공간이 가득 차면`, points: [
    { label: "끊긴 동안", value: `${josa(phone, "과", "와")} 연결이 끊긴 채 한 시간 씀`, applies: true, expected: `${josa(gear, "이", "가")} 혼자 ${josa(what, "을", "를")} 남긴다` },
    { label: "다시 이어짐", value: `${josa(phone, "과", "와")} 다시 연결됨`, applies: true, expected: `끊긴 동안의 ${josa(what, "이", "가")} ${phone}에도 나온다. 두 번 더해지지 않는다` },
    { label: "옮기다 또 끊김", value: `${josa(what, "을", "를")} 옮기는 도중 연결이 또 끊김`, applies: true, expected: "다음에 이어질 때 빠진 것 없이 옮겨진다" },
    { label: "오래 끊김", value: "일주일 동안 연결하지 않음", applies: true, open: true, expected: "며칠까지 남는지 기록해 PM에게 확인한다" },
    { label: "꺼짐", value: `연결이 끊긴 채 ${josa(gear, "이", "가")} 꺼졌다 켜짐`, applies: true, expected: `그때까지의 ${josa(what, "이", "가")} 남아 있다` },
  ] };
}

/** "자정에 걸음 수가 0으로 초기화된다" */
function zeroAtNight(text: string): Situations | undefined {
  const m = text.match(/^(?:매일\s*)?(?:밤\s*)?(?:자정|0시|12시|00:00)(?:에|마다|이 되면)\s+([가-힣 ]{1,12}?)[이가은는을를]\s*(?:0으로|처음으로|다시)\s*(?:초기화|돌아|시작|바뀐|되돌)/);
  if (!m || /"/.test(text)) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `자정에 ${what} 0`, ask: `다른 나라로 가서 시간대가 바뀌면`, points: [
    { label: "자정 바로 전", value: "23:59", applies: false, expected: `${josa(what, "이", "가")} 그대로다` },
    { label: "자정", value: "화면을 켠 채 00:00이 됨", applies: true, expected: `화면을 다시 열지 않아도 ${josa(what, "이", "가")} 0이 된다` },
    { label: "지난날 것", value: "자정이 지난 뒤 어제 기록을 엶", applies: false, expected: "어제 것은 지워지지 않고 남아 있다" },
    { label: "자정에 하는 중", value: "자정을 걸쳐 계속 움직임", applies: true, expected: "자정 앞의 것은 어제로, 뒤의 것은 오늘로 나뉜다" },
    { label: "꺼져 있었음", value: "꺼진 채 자정을 넘기고 아침에 켬", applies: true, expected: "어제 값에 이어지지 않고 0부터 센다" },
  ] };
}

/** "넘어지면 60초 뒤 보호자에게 연락한다" */
function callAfterFall(text: string): Situations | undefined {
  const m = text.match(/(넘어지|쓰러지|추락하|충돌하|부딪히)면\s+(\d+)\s*(초|분)\s*(?:뒤|후)에?\s+([가-힣 ]{1,10}?)(?:에게|한테|에)\s*(?:자동으로\s*)?(?:연락|전화|신고|알림|알린|문자)/);
  if (!m || /"/.test(text) || Number(m[2]) < 2) return undefined;
  const [, how, n, unit, who] = m;
  const did = { 넘어지: "넘어짐", 쓰러지: "쓰러짐", 추락하: "추락함", 충돌하: "충돌함", 부딪히: "부딪힘" }[how];
  const to = `${who}에게`;
  return { axis: "경계값", note: `${did} ${n}${unit} 뒤 연락`, ask: `${josa(who, "이", "가")} 받지 않으면`, points: [
    { label: "움직이지 않음", value: `${did}. ${n}${unit} 동안 아무것도 누르지 않음`, applies: true, expected: `${to} 연락이 간다. 어디인지 함께 알 수 있다` },
    { label: "괜찮다고 누름", value: `${did}. ${n}${unit}이 되기 전에 괜찮다고 누름`.replace("초이", "초가"), applies: false, expected: `연락이 가지 않는다` },
    { label: "그 직전", value: `${did}. ${Number(n) - 1}${unit}`, applies: false, expected: "아직 연락하지 않는다. 얼마 남았는지 알 수 있고 소리나 진동이 난다" },
    { label: "잘못 앎", value: "손뼉을 치거나 기기를 떨어뜨림", applies: false, expected: "연락이 가지 않는다. 가더라도 바로 취소할 수 있다" },
    { label: "연락할 길이 없음", value: `${did}. 휴대폰 연결과 인터넷이 없음`, applies: true, open: true, expected: "이어지는 대로 연락하는지, 다른 방법을 쓰는지 기록해 PM에게 확인한다" },
  ] };
}

/** "물 마신 양을 200mL씩 더할 수 있다" */
function addByStep(text: string): Situations | undefined {
  const m = text.match(/([가-힣 ]{1,12}?)[을를]\s*(\d+)\s*(mL|ml|L|잔|개|g|kg|분|회|km)씩\s*(?:더할|늘릴|추가할|올릴)\s*수 있/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, num, unit] = m;
  const n = Number(num);
  const name = what.trim();
  return { axis: "경계값", note: `${name} ${n}${unit}씩`, ask: `${josa(name, "은", "는")} 하루에 얼마까지 더할 수 있는지에 따라`, points: [
    { label: "한 번", value: "한 번 더함", applies: true, expected: `${n}${unit} 늘어난다` },
    { label: "빠르게 여러 번", value: "빠르게 다섯 번 누름", applies: true, expected: `${n * 5}${unit} 늘어난다. 빠지거나 더 늘지 않는다` },
    { label: "잘못 더함", value: "잘못 더한 것을 되돌림", applies: false, expected: `${n}${unit}만 줄어들고, 0보다 작아지지 않는다` },
    { label: "다른 양", value: `${n}${unit}이 아닌 양을 적으려 함`.replace("L이", "L가"), applies: true, open: true, expected: "따로 적을 수 있는지 기록해 PM에게 확인한다" },
    { label: "어제 것", value: "어제 빠뜨린 것을 오늘 더함", applies: true, open: true, expected: "어느 날에 더할지 고를 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "잠든 시간과 깬 시간을 자동으로 기록한다" */
function sleepLog(text: string): Situations | undefined {
  const m = text.match(/(?:잠든 시간|수면 시간|잠|수면)[^."]{0,14}?자동으로\s*(?:기록|측정|잰다|재|알아)/);
  if (!m || /"/.test(text)) return undefined;
  return { axis: "경계값", note: "잠 자동 기록", ask: "잘못 잡힌 시간을 고칠 수 있는지에 따라", points: [
    { label: "밤새 잠", value: "23시에 잠들어 7시에 깸", applies: true, expected: "두 날로 나뉘지 않고 한 번의 잠으로 8시간이 남는다" },
    { label: "누워만 있음", value: "잠들지 않고 누워서 영상을 한 시간 봄", applies: false, expected: "잠으로 세지 않는다" },
    { label: "도중에 깸", value: "새벽 3시에 10분 깼다가 다시 잠", applies: true, expected: "깬 10분이 따로 보이고, 잠이 두 번으로 끊기지 않는다" },
    { label: "낮잠", value: "낮에 30분 잠", applies: true, open: true, expected: "기록하는지, 밤잠과 더하는지 기록해 PM에게 확인한다" },
    { label: "기기를 벗고 잠", value: "기기를 벗어 두고 잠", applies: false, expected: "0시간이 아니라 기록이 없다고 나온다" },
  ] };
}

/** "보강권은 받은 달의 말일까지 쓸 수 있다" */
function monthEnd(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+)[은는이가]\s+(받은|산|가입한|만든|발급된|발급받은|적립된|적립한)\s*달의?\s*(?:말일|마지막 날)까지\s+([가-힣 ]{1,16}?) 수 있/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, how, act] = m;
  return { axis: "경계값", note: `${how} 달의 말일`, ask: `말일에 ${how} ${josa(what, "은", "는")} 그날 끝나는지에 따라`, points: [
    { label: "말일의 끝", value: `1월 10일에 ${how} ${josa(what, "을", "를")} 1월 31일 23:59에 씀`, applies: true, expected: `${act} 수 있다` },
    { label: "다음 달 첫날", value: `1월 10일에 ${how} ${josa(what, "을", "를")} 2월 1일 00:00에 씀`, applies: false, expected: `기간이 끝나 ${act} 수 없고, 언제까지였는지 알 수 있다` },
    { label: "짧은 달", value: `2월 10일에 ${how} ${what}`, applies: true, expected: `2월의 마지막 날(28일, 윤년이면 29일)까지 ${act} 수 있고, 3월 1일부터는 ${act} 수 없다` },
    { label: `말일에 ${how} 것`, value: `1월 31일 23:50에 ${how} ${what}`, applies: true, open: true, expected: "10분 뒤에 끝나는지, 다음 달까지 쓸 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "절반 이상 결석하면 다음 달 우선 등록을 할 수 없다" */
function halfOf(text: string): Situations | undefined {
  const m = text.match(/(?:절반|과반(?:수)?|반)(?:을|를|이|가)?\s*(이상|넘게|넘어|초과)[^.,"]{0,12}?\s([가-힣]+)면\s+([^."]+)/);
  if (!m) return undefined;
  const incl = m[1] === "이상";
  const act = m[3].trim();
  const yes = `다음이 일어난다: ${act}`;
  const no = `다음이 일어나지 않는다: ${act}`;
  return { axis: "경계값", note: `절반 ${m[1]}`, ask: "절반을 셀 때 취소되거나 빠진 것도 전체에 넣는지에 따라", points: [
    { label: "절반에 하나 모자람", value: "전체 10 가운데 4", applies: false, expected: no },
    { label: "꼭 절반", value: "전체 10 가운데 5", applies: incl, expected: incl ? yes : no },
    { label: "절반보다 하나 많음", value: "전체 10 가운데 6", applies: true, expected: yes },
    { label: "전체가 홀수, 절반 아래", value: "전체 9 가운데 4", applies: false, expected: `4.5를 4로 내려 세지 않는다. ${no}` },
    { label: "전체가 홀수, 절반 위", value: "전체 9 가운데 5", applies: true, expected: yes },
  ] };
}

/** "레벨 테스트에 합격하면 다음 반으로 올라간다" */
function passTest(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: 테스트| 시험)?|테스트|시험)에\s*(합격|통과)하면\s+([^."]+)/);
  if (!m || !/(테스트|시험|심사|평가|검사|인증)$/.test(m[1])) return undefined;
  const [, what, ok, rest] = m;
  const act = rest.trim();
  return { axis: "경계값", note: `${what} ${ok}과 그렇지 않을 때`, ask: `${what}에 ${ok}하지 못하면`, points: [
    { label: ok, value: `${what}에 ${ok}함`, applies: true, expected: `다음이 일어난다: ${act}` },
    { label: `${ok}하지 못함`, value: `${what}에 ${ok}하지 못함`, applies: false, expected: `다음이 일어나지 않는다: ${act}` },
    { label: "결과가 나오기 전", value: `${josa(what, "을", "를")} 치렀지만 결과가 아직 없음`, applies: false, expected: `아직 다음이 일어나지 않고, 결과를 기다리는 중임을 알 수 있다: ${act}` },
    { label: "결과를 고침", value: `${ok}으로 입력했다가 바로잡음`, applies: true, open: true, expected: "이미 일어난 일을 되돌리는지 기록해 PM에게 확인한다" },
  ] };
}

/** "대기 1번부터 차례로 자리를 준다" */
function waitTurn(text: string): Situations | undefined {
  const m = text.match(/대기[^."]{0,12}?(?:차례로|차례대로|순서대로|순번대로|번호대로)\s+([^."]+)/);
  if (!m) return undefined;
  const act = m[1].trim();
  return { axis: "경계값", note: "대기 순서", ask: "차례가 온 사람이 답하지 않으면 언제 다음 사람에게 넘기는지에 따라", points: [
    { label: "자리 하나", value: "대기 1번, 2번이 있고 자리가 하나 남", applies: true, expected: `1번에게만 다음이 일어난다: ${act}. 2번은 그대로 기다린다` },
    { label: "1번이 사양함", value: "대기 1번이 받지 않겠다고 함", applies: true, expected: "2번에게 넘어가고, 1번에게 다시 가지 않는다" },
    { label: "자리 둘이 한꺼번에", value: "대기 3명이 있고 자리가 동시에 둘 남", applies: true, expected: "1번과 2번이 하나씩 받고, 한 자리를 둘이 받지 않는다" },
    { label: "앞사람이 대기를 취소", value: "대기 1번이 취소한 뒤 자리가 남", applies: true, expected: "2번이 맨 앞이 되어 받고, 화면의 순번도 당겨진다" },
  ] };
}

/** "강사가 바뀌면 수강생에게 알린다" */
function swappedTell(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]{1,14}?)[이가]\s*바뀌면\s+([가-힣]+)에게\s+(?:[가-힣]+[을를으로]*\s)?(?:알린다|알려 준다|알림을 보낸다|보낸다)/);
  if (!m || /"/.test(text)) return undefined;
  const [, what, who] = m;
  return { axis: "경계값", note: `${what} 바뀜`, points: [
    { label: "바뀜", value: `${josa(what, "을", "를")} 다른 것으로 바꿈`, applies: true, expected: `관련된 ${who}에게 한 번만 가고, 무엇이 무엇으로 바뀌었는지 알 수 있다` },
    { label: "그대로 저장", value: `${josa(what, "을", "를")} 바꾸지 않고 다시 저장함`, applies: false, expected: "아무 알림도 가지 않는다" },
    { label: "바꿨다가 되돌림", value: `${josa(what, "을", "를")} 바꾸고 1분 안에 원래대로 되돌림`, applies: true, open: true, expected: `${who}에게 마지막 상태가 정확히 전해지는지, 몇 번 가는지 기록해 PM에게 확인한다` },
    { label: "관련 없는 사람", value: `이 ${josa(what, "과", "와")} 관련 없는 ${who}`, applies: false, expected: "알림이 가지 않는다" },
  ] };
}

/** "데크: 주중 30,000원 / 주말 45,000원" */
function priceRow(text: string): Situations | undefined {
  const m = text.match(/^([^:"]{1,20}):\s*([가-힣A-Za-z ]{1,10}? ?\d[\d,]*원(?:\s*\/\s*[가-힣A-Za-z ]{1,10}? ?\d[\d,]*원)+)\.?$/);
  const cols = m?.[2].split("/").map((x) => x.trim().match(/^(.+?) ?(\d[\d,]*원)$/)) ?? [];
  if (!m || cols.length > 6 || cols.some((c) => !c)) return undefined;
  const name = m[1].trim();
  const week = /(주중|평일).*(주말|휴일)/.test(m[2]);
  return { axis: "경계값", note: `${name} 요금`, ...(week && { ask: "금요일과 공휴일 전날이 주중인지 주말인지에 따라" }), points: [
    ...cols.map((c) => ({ label: c![1], value: `${name}, ${c![1]}`, applies: true, expected: `요금이 ${c![2]}으로 나오고, 결제 금액도 같다` })),
    ...(week ? [
      { label: "금요일", value: `${name}, 금요일`, applies: true, open: true, expected: "어느 요금인지 기록해 PM에게 확인한다" },
      { label: "주중과 주말에 걸침", value: /^\d+\s*(?:명|시간|분)|성인|어른|청소년|어린이|학생|경로|일반/.test(name) ? `${name}, 금요일 밤에 시작해 토요일에 끝남` : `${name}, 일요일부터 2박`, applies: true, open: true, expected: "날마다 그날의 요금을 더하는지, 시작한 날의 요금을 모두 적용하는지 기록해 PM에게 확인한다" },
    ] : []),
  ] };
}

/** "이용 당일에는 환불하지 않는다" */
function notOnDay(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]{2,8}) 당일(?:에는|은|에)\s+([^."]*?(?:않는다|수 없다|불가하다|불가능하다|안 된다))\.?$/);
  if (!m) return undefined;
  const [, what, act] = m;
  return { axis: "경계값", note: `${what} 전날과 당일`, ask: `전날에는 어디까지 되는지에 따라`, points: [
    { label: "전날 밤", value: `${what} 전날 23:59`, applies: false, expected: `이 제한을 받지 않는다: ${act}` },
    { label: "당일이 됨", value: `${what} 당일 00:00`, applies: true, expected: `다음과 같이 동작하고, 그 전에 알 수 있다: ${act}` },
    { label: "화면을 연 채 자정을 넘김", value: `${what} 전날 23:59에 화면을 열고 당일 00:01에 누름`, applies: true, expected: `누른 시각을 기준으로 한다: ${act}` },
    { label: "이미 지난 뒤", value: `${what} 다음 날`, applies: true, expected: `당일과 똑같이 동작한다: ${act}` },
  ] };
}

/** "비가 와도 취소되지 않는다. 단, 경보가 내리면 환불한다" */
function butWhen(text: string): Situations | undefined {
  const m = text.match(/^([^."]+)\.\s*(?:단|다만),?\s*([^."]+?면)\s+([^."]+)\.?$/);
  if (!m) return undefined;
  const [, base, when, act] = m.map((x) => x.trim());
  return { axis: "경계값", note: "단서에 해당할 때와 아닐 때", ask: "단서에 해당했다가 다시 아니게 되면", points: [
    { label: "단서에 해당하지 않음", value: `"${when}"에 해당하지 않는 상태`, applies: false, expected: `원래대로 동작한다: ${base}` },
    { label: "단서에 해당함", value: `"${when}"에 해당하는 상태`, applies: true, expected: `원래 규칙 대신 다음이 일어난다: ${act}` },
    { label: "도중에 바뀜", value: `처음에는 아니었다가 "${when}"에 해당하게 된 상태`, applies: true, expected: `바뀐 때부터 다음이 일어난다: ${act}` },
    { label: "풀림", value: `"${when}"에 해당했다가 다시 아니게 된 상태`, applies: false, open: true, expected: "이미 처리한 것을 그대로 두는지 기록해 PM에게 확인한다" },
  ] };
}

/** "year는 필수이며 1990 이상 올해 이하의 정수이다" */
function yearRange(text: string): Situations | undefined {
  const m = text.match(/^([\w가-힣 ]{1,14}?)[은는]\s[^.]*?((?:19|20)\d\d)년? 이상 (올해|현재 연도|(?:19|20)\d\d)년? 이하/);
  if (!m) return undefined;
  const [, name, from, to] = m;
  const now = /^\d/.test(to);
  const last = now ? to : "올해";
  const next = now ? String(Number(to) + 1) : "내년";
  const must = /필수/.test(text);
  return { axis: "경계값", note: `${name}: ${from}~${last}`, ...(!now && { ask: "올해를 어느 나라 시간으로 정하는지에 따라" }), points: [
    { label: `${from} 직전`, value: `${name} ${Number(from) - 1}`, applies: false, expected: "받지 않고 오류로 응답한다" },
    { label: `${from}`, value: `${name} ${from}`, applies: true, expected: "받아들인다" },
    { label: last, value: `${name} ${last}`, applies: true, expected: "받아들인다" },
    { label: next, value: `${name} ${next}`, applies: false, expected: "받지 않고 오류로 응답한다" },
    { label: "숫자가 아님", value: `${name} "이천이십", 2020.5, 20`, applies: false, expected: "세 값 모두 받지 않고 오류로 응답한다" },
    { label: "보내지 않음", value: `${name} 없이 요청`, applies: false, expected: must ? "필수 값이 빠졌다는 오류로 응답한다" : "생략했을 때의 규칙대로 처리한다" },
  ] };
}

/** "토큰이 없거나 만료되면 401을 반환한다" */
function tokenAuth(text: string): Situations | undefined {
  const m = text.match(/토큰이 없거나 만료되(?:면|었으면)\s*,?\s*(4\d\d)/);
  if (!m) return undefined;
  const no = `${m[1]}을 응답하고 데이터가 나오지 않는다`;
  return { axis: "경계값", note: "토큰의 상태", points: [
    { label: "토큰 없음", value: "Authorization 헤더 없이 요청", applies: true, expected: no },
    { label: "만료된 토큰", value: "만료된 지 1초 지난 토큰", applies: true, expected: no },
    { label: "고친 토큰", value: "유효한 토큰의 마지막 글자를 바꾼 값", applies: true, expected: no },
    { label: "형식이 다름", value: "Bearer를 빼고 토큰만 넣은 값, 빈 값", applies: true, expected: no },
    { label: "유효한 토큰", value: "만료 1분 전인 토큰", applies: false, expected: "정상으로 응답한다" },
  ] };
}

/** "분당 60회를 초과하면 429를 반환한다" */
function tooMany(text: string): Situations | undefined {
  const m = text.match(/(초|분|시간)당 (\d[\d,]*)\s*(?:회|건|번)[을를]? (?:초과하면|넘으면)\s[^.]*429/);
  if (!m) return undefined;
  const [, per, n] = m;
  const over = Number(n.replace(/,/g, "")) + 1;
  const wait = /Retry-After/i.test(text);
  return { axis: "경계값", note: `${per}당 ${n}회`, ask: "한도를 토큰, 계정, IP 가운데 무엇으로 세는지에 따라", points: [
    { label: "한도까지", value: `1${per} 안에 ${n}번째 요청`, applies: false, expected: "정상으로 응답한다" },
    { label: "한도를 넘음", value: `1${per} 안에 ${over}번째 요청`, applies: true, expected: `429를 응답하고 요청한 일은 처리되지 않는다${wait ? ". Retry-After 헤더에 0보다 큰 값이 있다" : ""}` },
    { label: "기다린 뒤", value: wait ? "429를 받고 Retry-After만큼 기다린 뒤 다시 요청" : `429를 받고 1${per} 뒤에 다시 요청`, applies: false, expected: "정상으로 응답한다" },
    { label: "다른 사용자", value: "한 사용자가 한도를 넘긴 상태에서 다른 토큰으로 요청", applies: false, open: true, expected: "다른 사용자의 요청까지 막히는지 기록해 PM에게 확인한다" },
  ] };
}

/** "날짜는 ISO 8601 형식(UTC)으로 준다" */
function isoDate(text: string): Situations | undefined {
  if (!/ISO ?8601/i.test(text) || !/UTC/.test(text)) return undefined;
  return { axis: "정상", note: "날짜 형식과 시간대", points: [
    { label: "날짜가 달라지는 시각", value: "한국 시각 2027년 1월 1일 08:00에 만든 자료", applies: true, expected: "2026-12-31T23:00:00Z로 나온다(소수 초가 붙어도 된다)" },
    { label: "모든 날짜 항목", value: "응답에 든 날짜 항목 전부", applies: true, expected: "모두 끝에 Z나 +00:00이 붙어 있고, 형식이 서로 같다" },
    { label: "날짜가 없는 자료", value: "아직 날짜가 정해지지 않은 자료", applies: true, expected: "빈 글자나 1970-01-01이 아니라 null이거나 항목이 없다" },
  ] };
}

/** "한 번에 20건씩 주고 다음 페이지가 있으면 next_cursor를 함께 준다" */
function cursorPage(text: string): Situations | undefined {
  const m = text.match(/(\d[\d,]*)\s*(건|개)씩[^.]*?(next_\w+|\w*cursor\w*|커서)/i);
  if (!m) return undefined;
  const [, n, unit, key] = m;
  const size = Number(n.replace(/,/g, ""));
  return { axis: "경계값", note: `${n}${unit}씩 나눠 받기`, ask: `${josa(key, "이", "가")} 잘못되었거나 오래되었으면`, points: [
    { label: "없음", value: `전체 0${unit}`, applies: true, expected: `빈 목록이 나오고 ${key} 값이 없다` },
    { label: "한 페이지에 딱 맞음", value: `전체 ${size}${unit}`, applies: true, expected: `${size}${unit}이 나오고 ${key} 값이 없다` },
    { label: "한 건 넘침", value: `전체 ${size + 1}${unit}`, applies: true, expected: `${size}${unit}과 ${key} 값이 나오고, 이어서 요청하면 1${unit}이 나오며 ${key} 값이 없다` },
    { label: "넘기는 사이에 추가됨", value: `첫 페이지를 받은 뒤 새 자료 1${unit}을 더하고 다음 페이지 요청`, applies: true, expected: "이미 받은 자료가 다시 나오거나 빠지지 않는다" },
    { label: "잘못된 값", value: `${key}에 아무 글자나 넣어 요청`, applies: false, open: true, expected: "서버 오류(5xx)가 나지 않는다. 어떤 코드를 응답하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "limit은 최대 100이며 넘으면 100으로 처리한다" */
function clampTo(text: string): Situations | undefined {
  const m = text.match(/^(\w{2,20})[은는]\s최대 (\d[\d,]*)(?:이며|이고),?\s*(?:넘으면|초과하면) (\d[\d,]*)[으]?로 (?:처리|바꾼|바꿔|맞춘)/);
  if (!m || m[2] !== m[3]) return undefined;
  const [, name, n] = m;
  const max = Number(n.replace(/,/g, ""));
  return { axis: "경계값", note: `${name} 최대 ${n}`, ask: `${name}에 0이나 음수를 넣으면`, points: [
    { label: "최댓값", value: `${name}=${max}`, applies: true, expected: `오류 없이 ${n}까지 처리한다` },
    { label: "최댓값을 넘음", value: `${name}=${max + 1}`, applies: true, expected: `오류를 내지 않고 ${n}으로 처리한다` },
    { label: "아주 큰 값", value: `${name}=999999999999`, applies: true, expected: `서버 오류 없이 ${n}으로 처리한다` },
    { label: "0과 음수", value: `${name}=0, ${name}=-1`, applies: false, open: true, expected: "서버 오류(5xx)가 나지 않는다. 어떻게 처리하는지 기록해 PM에게 확인한다" },
    { label: "보내지 않음", value: `${name} 없이 요청`, applies: false, expected: "정해 둔 기본값으로 처리한다" },
  ] };
}

/** "같은 Idempotency-Key로 다시 요청하면 처음 결과를 그대로 반환한다" */
function idempotent(text: string): Situations | undefined {
  const key = text.match(/Idempotency-?Key|멱등 ?키/i)?.[0];
  if (!key || !/(?:다시|두 번|재)\s*(?:요청|호출|보내)/.test(text)) return undefined;
  return { axis: "경계값", note: `같은 ${key}로 다시 요청`, ask: `같은 ${key}로 다른 내용을 보내면`, points: [
    { label: "같은 키, 같은 내용", value: `같은 ${key}와 같은 내용으로 두 번 요청`, applies: true, expected: "두 응답의 코드와 내용이 같고, 자료는 한 건만 생긴다" },
    { label: "동시에 요청", value: `같은 ${key}로 동시에 두 번 요청`, applies: true, expected: "자료는 한 건만 생긴다" },
    { label: "응답을 못 받음", value: `첫 요청의 응답을 받기 전에 연결을 끊고 같은 ${key}로 다시 요청`, applies: true, expected: "처음 처리한 결과를 받고, 자료는 한 건만 생긴다" },
    { label: "같은 키, 다른 내용", value: `같은 ${key}로 내용을 바꿔 요청`, applies: false, open: true, expected: "처음 결과를 주는지 오류를 내는지 기록해 PM에게 확인한다" },
    { label: "처음이 실패", value: `첫 요청이 서버 오류로 실패한 뒤 같은 ${key}로 다시 요청`, applies: false, open: true, expected: "다시 처리하는지, 실패한 결과를 되풀이하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "시세가 5% 이상 바뀌면 웹훅을 보내고, 실패하면 최대 3번 다시 보낸다" */
function webhookRetry(text: string): Situations | undefined {
  const m = text.match(/^(.+?면)\s*,?\s*(?:웹훅|webhook)[을를]?\s[^.]*?실패하면\s*(?:최대\s*)?(\d+)\s*(?:번|회)(?:까지)?\s*(?:더 |다시 |재)/i);
  if (!m) return undefined;
  const [, when, n] = m;
  const all = Number(n) + 1;
  const pct = when.match(/^(.*?)(\d+)\s*% 이상/);
  return { axis: "경계값", note: `웹훅을 최대 ${n}번 다시 보냄`, ask: `${n}번을 다시 보내도 모두 실패하면`, points: [
    ...(pct ? [
      { label: `${pct[2]}% 직전`, value: `${pct[1].trim()} ${(Number(pct[2]) - 0.1).toFixed(1)}% 바뀜`, applies: false, expected: "웹훅을 보내지 않는다" },
      { label: `${pct[2]}%`, value: `${pct[1].trim()} ${pct[2]}% 바뀜`, applies: true, expected: "웹훅을 보낸다" },
      ...(/바뀌|변하|변동/.test(when) ? [{ label: "내려간 쪽", value: `${pct[1].trim()} ${pct[2]}% 내려감`, applies: true, expected: "올라갔을 때와 똑같이 웹훅을 보낸다" }] : []),
    ] : []),
    { label: "한 번에 받음", value: "받는 서버가 처음부터 200으로 답함", applies: true, expected: "한 번만 보내고 더 보내지 않는다" },
    { label: "한 번 실패", value: "받는 서버가 처음에만 500으로 답함", applies: true, expected: "다시 한 번 보내고, 성공하면 멈춘다" },
    { label: "계속 실패", value: "받는 서버가 계속 500으로 답함", applies: true, expected: `처음 1번과 다시 ${n}번을 더해 모두 ${all}번 보내고 멈춘다` },
    { label: "늦게 답함", value: "받는 서버가 처리는 했지만 답이 늦어 실패로 여김", applies: true, expected: "다시 보낸 웹훅에 같은 식별 값이 있어 받는 쪽이 중복을 가려낼 수 있다" },
  ] };
}

/** "DELETE /v1/watches/{id}: 관심 차량을 삭제한다. 없는 id이면 404를 반환한다" */
function deleteApi(text: string): Situations | undefined {
  const m = text.match(/^DELETE \S+?:?\s+([^.]*?(?:삭제|취소|해지|제거)[^.]*?다)\.?(?:\s|$)/);
  if (!m) return undefined;
  const missing = text.match(/(?:없는|존재하지 않는)[^.]*?(4\d\d)/)?.[1];
  return { axis: "경계값", note: "삭제", ask: missing ? undefined : "이미 지운 것을 다시 지우면", points: [
    { label: "삭제", value: "있는 id로 요청한 뒤 같은 id를 조회", applies: true, expected: "성공 코드(2xx)를 응답하고, 조회하면 나오지 않는다" },
    { label: "다른 자료", value: "두 건 가운데 한 건을 삭제", applies: true, expected: "나머지 한 건은 그대로 남아 있다" },
    { label: "없는 id", value: "한 번도 없던 id로 요청", applies: true, expected: missing ? `${missing}를 응답하고 아무것도 지워지지 않는다` : "서버 오류(5xx)가 나지 않고 아무것도 지워지지 않는다" },
    { label: "두 번 삭제", value: "같은 id로 두 번 요청", applies: true, expected: missing ? `두 번째는 ${missing}를 응답한다` : "두 번째 응답을 기록해 PM에게 확인한다" },
    { label: "다른 사람의 것", value: "다른 사용자가 만든 id로 요청", applies: false, expected: "지워지지 않고 오류 코드(4xx)를 응답한다" },
  ] };
}

/** "단체는 20명부터 10% 할인하고" */
function groupFrom(text: string): Situations | undefined {
  const m = text.match(/(\d+)(명|인|개|장|박스|권)\s*(?:부터|이상(?:이면|은|부터)?)\s*(?:은|는)?\s*(\d+)% 할인/);
  if (!m || !/단체|묶음|대량|모임/.test(text)) return undefined;
  const [, n, unit, off] = m;
  const from = Number(n);
  const won = (k: number, cut: boolean) => (k * 1000 * (cut ? 1 - Number(off) / 100 : 1)).toLocaleString("ko-KR");
  return { axis: "경계값", note: `${n}${unit}부터 ${off}% 할인`, ask: `할인을 받은 뒤 취소해서 ${n}${unit}보다 줄면`, points: [
    { label: `${from - 1}${unit}`, value: `1${unit}에 1,000원, ${from - 1}${unit}`, applies: false, expected: `할인 없이 ${won(from - 1, false)}원이다` },
    { label: `${from}${unit}`, value: `1${unit}에 1,000원, ${from}${unit}`, applies: true, expected: `${from}${unit} 모두 할인되어 ${won(from, true)}원이다` },
    { label: `${from + 1}${unit}`, value: `1${unit}에 1,000원, ${from + 1}${unit}`, applies: true, expected: `${from + 1}${unit} 모두 할인되어 ${won(from + 1, true)}원이다` },
    { label: "할인 뒤에 줄어듦", value: `${from}${unit}으로 할인받은 뒤 1${unit}을 취소`, applies: false, open: true, expected: "할인을 거두는지 그대로 두는지 기록해 PM에게 확인한다" },
  ] };
}

/** "만 65세 이상과 만 6세 이하는 무료" */
function freeAges(text: string): Situations | undefined {
  const m = text.match(/(\d+)세 이상(?:과|이나|이거나|또는|,|및)\s*(?:만\s*)?(\d+)세 이하[는은]?\s*(?:[가-힣 ]{0,8})(무료|면제)/);
  if (!m || Number(m[1]) <= Number(m[2])) return undefined;
  const [old, young] = [Number(m[1]), Number(m[2])];
  return { axis: "경계값", note: `${old}세 이상, ${young}세 이하 무료`, ask: "나이를 무엇으로 확인하는지에 따라", points: [
    { label: `${old - 1}세`, value: `${old}번째 생일 하루 전`, applies: false, expected: "무료가 아니라 정해진 요금을 낸다" },
    { label: `${old}세`, value: `${old}번째 생일 당일`, applies: true, expected: "무료이다" },
    { label: `${young}세`, value: `${young + 1}번째 생일 하루 전`, applies: true, expected: "무료이다" },
    { label: `${young + 1}세`, value: `${young + 1}번째 생일 당일`, applies: false, expected: "무료가 아니라 정해진 요금을 낸다" },
    { label: "나이를 확인할 수 없음", value: "신분증이나 증명서를 보이지 않음", applies: false, open: true, expected: "무료로 들여보내는지 기록해 PM에게 확인한다" },
  ] };
}

/** "관람은 오전 9시부터 오후 6시까지, 입장은 마감 1시간 전까지" */
function lastEntry(text: string): Situations | undefined {
  const m = text.match(/(오전|오후)?\s*(\d{1,2})시부터\s*(오전|오후)?\s*(\d{1,2})시까지[^.]*?(입장|주문|접수|입실|발권)[은는]?\s*(?:마감|종료|폐장|폐관)\s*(\d+)(분|시간) 전까지/);
  if (!m) return undefined;
  const hour = (half: string | undefined, h: string) => (half === "오후" && Number(h) < 12 ? Number(h) + 12 : Number(h)) * 60;
  const at = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
  const [open, close, act] = [hour(m[1], m[2]), hour(m[3], m[4]), m[5]];
  const last = close - Number(m[6]) * (m[7] === "시간" ? 60 : 1);
  if (last <= open) return undefined;
  return { axis: "경계값", note: `${act} ${at(open)}~${at(last)}, 마감 ${at(close)}`, ask: `마감 시각에 아직 안에 있는 사람은 어떻게 되는지에 따라`, points: [
    { label: "열기 전", value: `${at(open - 1)}에 ${act}`, applies: false, expected: `${act}할 수 없다` },
    { label: "여는 시각", value: `${at(open)}에 ${act}`, applies: true, expected: `${act}할 수 있다` },
    { label: `마지막 ${act}`, value: `${at(last)}에 ${act}`, applies: true, expected: `${act}할 수 있다` },
    { label: `${act} 마감 뒤`, value: `${at(last + 1)}에 ${act}`, applies: false, expected: `아직 닫지 않았어도 ${act}할 수 없다` },
    { label: "안에 있는데 닫음", value: `${at(last)}에 ${act}해서 ${at(close)}까지 있음`, applies: true, open: true, expected: "마감 안내가 나오는지, 쓰던 기능이 끊기는지 기록해 PM에게 확인한다" },
  ] };
}

/** "매주 월요일은 휴관한다. 월요일이 공휴일이면 다음 날 휴관한다" */
function closedShift(text: string): Situations | undefined {
  const m = text.match(/([월화수목금토일])요일[은는]?\s*(휴관|휴무|휴업|쉰|쉬)[^.]*\.\s*[^.]*공휴일이면\s*(?:그\s*)?다음\s*날/);
  if (!m) return undefined;
  const day = m[1];
  const next = "월화수목금토일"["월화수목금토일".indexOf(day) + 1] ?? "월";
  return { axis: "경계값", note: `${day}요일 휴무와 공휴일`, ask: `${day}요일과 ${next}요일이 모두 공휴일이면`, points: [
    { label: `평소 ${day}요일`, value: `공휴일이 아닌 ${day}요일`, applies: true, expected: "문을 닫는다. 그날로는 예약할 수 없다" },
    { label: `공휴일인 ${day}요일`, value: `공휴일인 ${day}요일`, applies: false, expected: "문을 연다" },
    { label: "그다음 날", value: `공휴일인 ${day}요일의 다음 날(${next}요일)`, applies: true, expected: "대신 문을 닫는다. 그날로는 예약할 수 없다" },
    { label: `평소 ${next}요일`, value: `평소 ${next}요일`, applies: false, expected: "문을 연다" },
    { label: "이틀 연휴", value: `${day}요일과 ${next}요일이 모두 공휴일`, applies: true, open: true, expected: "언제 쉬는지 기록해 PM에게 확인한다" },
  ] };
}

/** "전시물 번호 세 자리를 입력해도 들을 수 있다" */
function codeDigits(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+ ?번호|코드)[는은이가]?\s*(한|두|세|네|다섯|여섯) 자리[^.]*입력/);
  if (!m) return undefined;
  const name = m[1];
  const n = ["한", "두", "세", "네", "다섯", "여섯"].indexOf(m[2]) + 1;
  const low = "12".padStart(n, "0").slice(-n);
  return { axis: "경계값", note: `${name} ${n}자리`, ask: `없는 ${josa(name, "을", "를")} 넣으면`, points: [
    { label: "있는 번호", value: `실제로 있는 ${name} ${n}자리`, applies: true, expected: "그 번호의 내용이 나온다" },
    { label: "0으로 시작", value: `${low}처럼 0으로 시작하는 번호`, applies: true, expected: "앞의 0을 지우지 않고 그 번호를 찾는다" },
    { label: "모자람", value: `${n - 1}자리만 입력`, applies: false, expected: "엉뚱한 번호의 내용이 나오지 않는다" },
    { label: "넘침", value: `${n + 1}자리 입력`, applies: false, expected: `${n}자리까지만 들어가거나 잘못되었다고 알려 준다` },
    { label: "없는 번호", value: `없는 ${name} ${n}자리`, applies: false, open: true, expected: "빈 화면이나 이전 내용이 나오지 않는다. 안내 문구는 PM에게 확인한다" },
  ] };
}

/** "해당 언어 해설이 없으면 영어로 들려준다" */
function langFallback(text: string): Situations | undefined {
  const m = text.match(/((?:[가-힣]+어(?:,|와|과|·|\s및)\s*)+[가-힣]+어)로[^.]*\.\s*[^.]*언어[^.]*없으면\s*([가-힣]+어)로/);
  if (!m) return undefined;
  const langs = m[1].split(/,|와 |과 |·| 및/).map((x) => x.trim()).filter(Boolean);
  const [main, back] = [langs.find((x) => x !== m[2]) ?? langs[0], m[2]];
  const other = ["프랑스어", "독일어", "스페인어"].find((x) => !langs.includes(x))!;
  return { axis: "정상", note: `언어 ${langs.length}가지와 ${back} 대체`, ask: `${josa(back, "으로", "로")} 된 것도 없으면`, points: [
    { label: "모든 언어", value: `${langs.join(", ")}를 차례로 고름`, applies: true, expected: "고른 언어로 나온다" },
    { label: "그 언어가 없음", value: `${main}를 고르고 ${main}가 없는 항목을 엶`, applies: true, expected: `${josa(back, "으로", "로")} 나오고, 고른 언어 설정은 ${main} 그대로이다` },
    { label: "다시 있는 항목", value: `${back}로 대신 나온 뒤 ${main}가 있는 항목을 엶`, applies: true, expected: `다시 ${main}로 나온다` },
    { label: "휴대폰이 다른 언어", value: `휴대폰 언어가 ${other}인 채 처음 켬`, applies: true, expected: `${back}로 나온다` },
    { label: "대체 언어도 없음", value: `${main}와 ${back}가 모두 없는 항목`, applies: false, open: true, expected: "멈추거나 빈 화면이 되지 않는다. 안내 문구는 PM에게 확인한다" },
  ] };
}

/** "가까운 전시물 5개를 거리순으로 보여 준다" */
function nearestFew(text: string): Situations | undefined {
  const m = text.match(/가까운 ([가-힣]+)[을를]?\s*(\d+)\s*(개|곳|명|대|건)[을를]?\s*(?:거리순|가까운 순)/);
  if (!m) return undefined;
  const [, what, n, unit] = m;
  return { axis: "경계값", note: `가까운 ${what} ${n}${unit}`, ask: "위치 권한을 허용하지 않으면", points: [
    { label: "더 많음", value: `주변에 ${what} ${Number(n) + 1}${unit}`, applies: true, expected: `가장 먼 하나를 뺀 ${josa(n + unit, "이", "가")} 가까운 것부터 나온다` },
    { label: "모자람", value: `주변에 ${what} ${Number(n) - 1}${unit}`, applies: true, expected: `${Number(n) - 1}${unit}만 나오고 빈 칸이 생기지 않는다` },
    { label: "움직임", value: `목록을 켠 채 다른 ${what} 쪽으로 걸어감`, applies: true, expected: "순서가 지금 위치에 맞게 바뀐다" },
    { label: "거리가 같음", value: `거리가 같은 ${what} 2${unit}`, applies: true, expected: "새로 고칠 때마다 둘의 순서가 뒤바뀌지 않는다" },
    { label: "위치를 모름", value: "위치 권한을 거부함, 위치 기능을 끔", applies: false, open: true, expected: "멈추지 않고 이유를 알려 준다. 문구는 PM에게 확인한다" },
  ] };
}

/** "저장 공간이 부족하면 필요한 용량을 알려 준다" */
function noSpace(text: string): Situations | undefined {
  const m = text.match(/(?:저장 ?공간|용량|메모리)[이가]\s*(?:부족하|모자라)[가-힣]*면\s*([^."]+)\.?$/);
  if (!m) return undefined;
  const act = m[1].trim();
  return { axis: "경계값", note: "남은 저장 공간", points: [
    { label: "딱 맞음", value: "받을 크기와 남은 공간이 같음", applies: false, expected: "끝까지 받거나, 받기 전에 모자란다고 알려 준다. 받다가 멈추지 않는다" },
    { label: "모자람", value: "100MB를 받는데 남은 공간이 99MB", applies: true, expected: `받기 전에 다음과 같이 동작한다: ${act}` },
    { label: "받는 도중에 참", value: "받는 동안 다른 앱이 공간을 다 씀", applies: true, expected: "멈춘 이유를 알려 주고, 받다 만 파일이 공간을 차지하지 않는다" },
    { label: "비운 뒤", value: "안내를 보고 공간을 비운 뒤 다시 받음", applies: false, expected: "앱을 다시 켜지 않아도 받을 수 있다" },
  ] };
}

/** "6일 전부터 2일 전까지는 그린피의 20%를 위약금으로 낸다" */
function feeSpan(text: string): Situations | undefined {
  const m = text.match(/^(?:[가-힣]+ )?(\d+)일 전부터 (\d+)일 전까지(?:는|에는)?\s+(?:취소하면\s+)?([가-힣 ]{1,10}?)의 (\d+)%[를을]?\s*(?:취소 )?(위약금|수수료)/);
  if (!m || Number(m[1]) < Number(m[2])) return undefined;
  const [from, to, base, rate, fee] = [Number(m[1]), Number(m[2]), m[3], Number(m[4]), m[5]];
  const won = `${(1000 * rate).toLocaleString("ko-KR")}원`;
  const rest = to === 1 ? "당일" : to === 2 ? "1일 전과 당일" : `${to - 1}일 전부터 당일`;
  return { axis: "경계값", note: `${from}일 전~${to}일 전 ${fee} ${rate}%`, ask: to > 0 ? `${rest}에 취소하면 ${josa(fee, "이", "가")} 얼마인지에 따라` : undefined, points: [
    { label: `${from + 1}일 전`, value: `${base} 100,000원, ${from + 1}일 전에 취소`, applies: false, expected: `이 ${josa(fee, "이", "가")} 붙지 않는다` },
    { label: `${from}일 전`, value: `${base} 100,000원, ${from}일 전에 취소`, applies: true, expected: `${josa(fee, "이", "가")} ${won}이다` },
    { label: `${to}일 전`, value: `${base} 100,000원, ${to}일 전에 취소`, applies: true, expected: `${josa(fee, "이", "가")} ${won}이다` },
    { label: `${to - 1}일 전`, value: `${base} 100,000원, ${to > 1 ? `${to - 1}일 전` : "당일"}에 취소`, applies: false, open: true, expected: `취소되는지와 ${fee} 금액을 기록해 PM에게 확인한다` },
  ] };
}

/** "라운드 전날 오후 6시까지 바꿀 수 있다" */
function eveUntil(text: string): Situations | undefined {
  const m = text.match(/([가-힣]{2,8}) 전날 (오전|오후|저녁|밤)?\s*(\d{1,2})시까지(?:만)?\s+([^."]*?)\s?수 있다\.?$/);
  if (!m) return undefined;
  const [, what, half, h, can] = m;
  const hour = Number(h) + (half && half !== "오전" && Number(h) < 12 ? 12 : 0);
  const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
  return { axis: "경계값", note: `${what} 전날 ${clock(hour * 60)}까지`, ask: `${what} 전날 ${clock(hour * 60)}가 지난 뒤에 하려고 하면`, points: [
    { label: "이틀 전 밤", value: `${what} 이틀 전 23:00`, applies: true, expected: `${can} 수 있다` },
    { label: `${clock(hour * 60 - 1)}`, value: `${what} 전날 ${clock(hour * 60 - 1)}`, applies: true, expected: `${can} 수 있다` },
    { label: `${clock(hour * 60 + 1)}`, value: `${what} 전날 ${clock(hour * 60 + 1)}`, applies: false, expected: `${can} 수 없다` },
    { label: "당일 아침", value: `${what} 당일 07:00`, applies: false, expected: `시각은 ${clock(hour * 60)} 전이지만 ${can} 수 없다` },
    { label: "화면을 연 채 지남", value: `${what} 전날 ${clock(hour * 60 - 1)}에 열고 ${clock(hour * 60 + 1)}에 저장`, applies: false, expected: "저장되지 않고, 고친 것처럼 보이지 않는다" },
  ] };
}

/** "예약은 라운드 4주 전 월요일 오전 10시에 열린다" */
function opensAt(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+) (\d+)주 전 ([월화수목금토일])요일 (오전|오후)?\s*(\d{1,2})시에 (?:열|시작|오픈)/);
  if (!m) return undefined;
  const [, what, weeks, day, half, h] = m;
  const hour = Number(h) + (half === "오후" && Number(h) < 12 ? 12 : 0);
  const at = `${weeks}주 전 ${day}요일`;
  return { axis: "경계값", note: `${at} ${hour}:00에 열림`, ask: `${what} 날짜가 ${day}요일이거나 그 전날이면 어느 ${day}요일에 열리는지에 따라`, points: [
    { label: "열리기 1분 전", value: `${at} ${String(hour - 1).padStart(2, "0")}:59`, applies: false, expected: "아직 예약할 수 없다" },
    { label: "열리는 시각", value: `${at} ${String(hour).padStart(2, "0")}:00`, applies: true, expected: "화면을 새로 열지 않아도 예약할 수 있는지 기록한다. 새로 열면 예약할 수 있다" },
    { label: "한 주 뒤 날짜", value: `${at} ${String(hour).padStart(2, "0")}:00에 한 주 뒤의 ${what} 날짜를 고름`, applies: false, expected: "아직 예약할 수 없다" },
    { label: "동시에 누름", value: `열리는 순간 두 사람이 같은 시간을 누름`, applies: true, expected: "한 사람만 예약되고, 다른 사람은 안 된 것을 바로 알 수 있다" },
    { label: `${day}요일과 그 전날`, value: `${what} 날짜가 ${day}요일인 때와 그 전날인 때`, applies: true, open: true, expected: "각각 언제 열리는지 기록해 PM에게 확인한다" },
  ] };
}

/** "한 팀은 3명 또는 4명이다. 3명이면 4명 요금을 낸다" */
function partyFee(text: string): Situations | undefined {
  const m = text.match(/(\d+)명\s*(?:또는|이나|아니면)\s*(\d+)명이다\.\s*(\d+)명이면\s*(\d+)명 (?:요금|금액|값)/);
  if (!m || m[1] !== m[3] || m[2] !== m[4]) return undefined;
  const [few, full] = [Number(m[1]), Number(m[2])];
  const won = `${(full * 10000).toLocaleString("ko-KR")}원`;
  return { axis: "경계값", note: `${few}명이나 ${full}명, 요금은 ${full}명`, ask: `${full}명으로 예약한 뒤 ${few}명보다 적어지면`, points: [
    { label: `${few - 1}명`, value: `${few - 1}명으로 예약`, applies: false, expected: "예약되지 않는다" },
    { label: `${few}명`, value: `1명 10,000원, ${few}명으로 예약`, applies: true, expected: `모두 ${won}이다` },
    { label: `${full}명`, value: `1명 10,000원, ${full}명으로 예약`, applies: true, expected: `모두 ${won}이다` },
    { label: `${full + 1}명`, value: `${full + 1}명으로 예약`, applies: false, expected: "예약되지 않는다" },
    { label: "예약 뒤에 줄어듦", value: `${full}명으로 예약한 뒤 1명이 빠짐`, applies: true, expected: `요금은 그대로 모두 ${won}이다` },
  ] };
}

/** "티오프 간격은 7분이다" */
function everyGap(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]{1,10}?) ?간격은 (\d+)분이다\.?$/);
  if (!m || Number(m[2]) > 59) return undefined;
  const [what, gap] = [m[1], Number(m[2])];
  const at = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
  const last = 420 + Math.floor(59 / gap) * gap; // 07:00부터 세어 7시대의 마지막 시간
  return { axis: "경계값", note: `${what} ${gap}분 간격`, points: [
    { label: "바로 다음", value: `07:00 다음 시간`, applies: true, expected: `${at(420 + gap)}이다` },
    { label: "시가 바뀔 때", value: `${at(last)} 다음 시간`, applies: true, expected: `${at(last + gap)}이다. 새 시의 0분부터 다시 세지 않는다` },
    { label: "하루 전체", value: `첫 시간부터 마지막 시간까지`, applies: true, expected: `빠지거나 겹치는 시간 없이 모두 ${gap}분씩 떨어져 있다` },
    { label: "목록에 없는 시간", value: `07:00과 ${at(420 + gap)} 사이의 시간으로 예약`, applies: false, expected: "예약되지 않는다" },
  ] };
}

/** "같은 날 두 팀까지 예약할 수 있다" */
function sameDayMax(text: string): Situations | undefined {
  const m = text.match(/^(?:한 사람은 |한 계정은 )?같은 날(?:에)? (한|두|세|네|\d+)\s?(팀|건|곳|자리|타임)까지(?:만)? ([가-힣]+)할 수 있다/);
  if (!m) return undefined;
  const n = Number(m[1]) || ["한", "두", "세", "네"].indexOf(m[1]) + 1;
  const [unit, act] = [m[2], m[3]];
  return { axis: "경계값", note: `같은 날 ${n}${unit}까지`, ask: `같은 날 ${n + 1}번째로 ${act}하면`, points: [
    { label: `${n}번째`, value: `같은 날 ${n}번째 ${unit} ${act}`, applies: true, expected: `${act}된다` },
    { label: `${n + 1}번째`, value: `같은 날 ${n + 1}번째 ${unit} ${act}`, applies: false, expected: `${act}되지 않는다` },
    { label: "다른 날", value: `같은 날 ${n}${unit}을 채운 뒤 다른 날로 ${act}`, applies: true, expected: `${act}된다` },
    { label: "하나를 취소한 뒤", value: `${n}${unit} 가운데 하나를 취소하고 같은 날 다시 ${act}`, applies: true, expected: `${act}된다` },
    { label: "동시에", value: `${n - 1}${unit}이 있을 때 두 기기에서 동시에 ${act}`, applies: false, expected: `모두 ${n}${unit}을 넘지 않는다` },
  ] };
}

/** "중단되면 친 홀만큼만 요금을 낸다" */
function paidPart(text: string): Situations | undefined {
  const m = text.match(/중단되면\s+(?:[가-힣]+ )?(친|쓴|탄|이용한|본|한) (홀|시간|구간|회차|거리)만큼만 (?:요금|금액|비용)/);
  if (!m || m[2] !== "홀") return undefined;
  return { axis: "경계값", note: "친 홀만큼만 요금", ask: "한 홀을 치다가 멈추면 그 홀도 세는지에 따라", points: [
    { label: "시작 전", value: "18홀 180,000원, 한 홀도 치지 않고 중단", applies: true, expected: "요금이 0원이다" },
    { label: "절반", value: "18홀 180,000원, 9홀을 마치고 중단", applies: true, expected: "요금이 90,000원이다" },
    { label: "한 홀 남음", value: "18홀 180,000원, 17홀을 마치고 중단", applies: true, expected: "요금이 170,000원이다" },
    { label: "모두 침", value: "18홀 180,000원, 18홀을 마친 뒤 비가 옴", applies: false, expected: "요금이 180,000원이다" },
    { label: "홀 도중", value: "18홀 180,000원, 10번째 홀을 치다가 중단", applies: true, open: true, expected: "9홀로 세는지 10홀로 세는지 기록해 PM에게 확인한다" },
  ] };
}

/** "스코어는 홀마다 1타부터 파의 두 배까지" */
function strokeRange(text: string): Situations | undefined {
  const m = text.match(/(\d+)타부터 파의 (두|세) 배까지/);
  if (!m) return undefined;
  const low = Number(m[1]);
  const x = m[2] === "두" ? 2 : 3;
  return { axis: "경계값", note: `${low}타부터 파의 ${m[2]} 배까지`, ask: "더 많이 친 홀은 어떻게 적는지에 따라", points: [
    { label: `${low - 1}타`, value: `파 3 홀에 ${low - 1}타`, applies: false, expected: "저장되지 않는다" },
    { label: `${low}타`, value: `파 3 홀에 ${low}타`, applies: true, expected: "저장된다" },
    { label: `파 3의 최대`, value: `파 3 홀에 ${3 * x}타`, applies: true, expected: "저장된다" },
    { label: `파 3의 최대를 넘음`, value: `파 3 홀에 ${3 * x + 1}타`, applies: false, expected: "저장되지 않는다" },
    { label: `파 5의 최대`, value: `파 5 홀에 ${5 * x}타`, applies: true, expected: "저장된다. 다른 파의 최대로 막지 않는다" },
    { label: `파 5의 최대를 넘음`, value: `파 5 홀에 ${5 * x + 1}타`, applies: false, expected: "저장되지 않는다" },
  ] };
}

/** "최근 20라운드 가운데 좋은 8개 평균" */
function bestOfRecent(text: string): Situations | undefined {
  const m = text.match(/최근 (\d+)\s?(라운드|경기|회|번|개|건)(?:의)? (?:가운데|중(?:에서)?) (좋은|높은|낮은|빠른) (\d+)\s?(?:개|건|회|번)(?:의)? 평균/);
  if (!m || Number(m[4]) >= Number(m[1])) return undefined;
  const [, n, unit, pick, k] = m;
  return { axis: "경계값", note: `최근 ${n}${unit} 중 ${pick} ${k}개 평균`, ask: `기록이 ${n}${unit}보다 적으면`, points: [
    { label: `꼭 ${n}${unit}`, value: `기록 ${n}${unit}`, applies: true, expected: `${pick} ${k}개만 골라 계산한 평균과 같다` },
    { label: "오래된 기록이 밀려남", value: `가장 오래된 것이 가장 ${pick} 기록일 때 하나를 더함`, applies: true, expected: "밀려난 기록은 평균에서 빠진다" },
    { label: "평균에 들지 않는 기록", value: `${k}개보다 못한 기록을 하나 더함`, applies: true, expected: "밀려난 기록이 평균에 들지 않았다면 값이 그대로이다" },
    { label: "기록을 고침", value: `평균에 든 기록 하나를 고치거나 지움`, applies: true, expected: "고친 값으로 다시 계산된다" },
    { label: "기록이 모자람", value: `기록 ${Number(n) - 1}${unit}`, applies: false, open: true, expected: "값이 나오는지, 몇 개로 계산하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "참석 주식의 3분의 2 이상이 찬성해야 가결된다" */
function fraction(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)의 (\d+)분의 (\d+) 이상[이가]? ([가-힣]+?)(?:해야|하면) ([가-힣]+)된다/);
  if (!m || Number(m[3]) >= Number(m[2])) return undefined;
  const [, whole, low, high, act, end] = m;
  const all = Number(low) * 100;
  const cut = Number(high) * 100;
  return { axis: "경계값", note: `${whole}의 ${low}분의 ${high} 이상`, ask: `${act}도 반대도 하지 않은 것을 ${whole}에 넣어 세는지에 따라`, points: [
    { label: "하나 모자람", value: `${whole} ${all} 가운데 ${cut - 1} ${act}`, applies: false, expected: `${end}되지 않는다` },
    { label: "꼭 맞음", value: `${whole} ${all} 가운데 ${cut} ${act}`, applies: true, expected: `${end}된다` },
    { label: "나누어떨어지지 않음 (모자람)", value: `${whole} ${all + 1} 가운데 ${cut} ${act}`, applies: false, expected: `${end}되지 않는다. 반올림해서 ${end}시키지 않는다` },
    { label: "나누어떨어지지 않음 (넘음)", value: `${whole} ${all + 1} 가운데 ${cut + 1} ${act}`, applies: true, expected: `${end}된다` },
  ] };
}

/** "참석 주식의 과반이 찬성하면 가결된다" */
function majority(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+(?: [가-힣]+)?)의 과반(?:수)?[이가] ([가-힣]+?)(?:해야|하면) ([가-힣]+)된다/);
  if (!m) return undefined;
  const [, whole, act, end] = m;
  return { axis: "경계값", note: `${whole}의 과반`, ask: `기권을 ${whole}에 넣어 세는지에 따라`, points: [
    { label: "꼭 절반", value: `${whole} 100 가운데 50 ${act}`, applies: false, expected: `${end}되지 않는다. 절반은 과반이 아니다` },
    { label: "절반보다 하나 많음", value: `${whole} 100 가운데 51 ${act}`, applies: true, expected: `${end}된다` },
    { label: "홀수에서 모자람", value: `${whole} 101 가운데 50 ${act}`, applies: false, expected: `${end}되지 않는다` },
    { label: "홀수에서 넘음", value: `${whole} 101 가운데 51 ${act}`, applies: true, expected: `${end}된다` },
    { label: "기권이 섞임", value: `${whole} 100 가운데 45 ${act}, 40 반대, 15 기권`, applies: true, open: true, expected: "기권을 빼고 세는지 넣고 세는지 결과를 기록해 PM에게 확인한다" },
  ] };
}

/** "안건마다 찬성, 반대, 기권 중 하나를 고른다" */
function pickOne(text: string): Situations | undefined {
  const m = text.match(/^(?:([가-힣]+)마다 )?([가-힣A-Za-z]+(?:, ?[가-힣A-Za-z]+)+) (?:중|가운데)(?:에서)? 하나[를만]? (?:고른다|선택한다|고를 수 있다|선택할 수 있다)/);
  if (!m) return undefined;
  const items = m[2].split(/, ?/);
  if (items.length > 6) return undefined;
  const last = items[items.length - 1];
  const each = m[1];
  return { axis: "정상", note: `${items.join(", ")} 중 하나`, points: [
    { label: "하나씩 고름", value: `${items.join(", ")} 차례로 골라 저장`, applies: true, expected: "고른 것이 그대로 저장된다" },
    { label: "바꿔 고름", value: `${items[0]} 다음에 ${last} 선택`, applies: true, expected: `${last}만 골라져 있고 ${josa(items[0], "은", "는")} 풀린다` },
    { label: "목록에 없는 값", value: "목록에 없는 값을 주소나 개발자 도구로 보냄", applies: false, expected: "저장되지 않는다" },
    { label: "다른 것에 섞임", value: `${each ? `두 ${each}에서 ${josa(items[0], "과", "와")} ${josa(last, "을", "를")} 각각 고름` : `${items[0]} 저장한 뒤 다시 엶`}`, applies: true, expected: `${each ? `${each}마다 고른 것이 따로 저장된다` : `${josa(items[0], "이", "가")} 골라져 있다`}` },
  ] };
}

/** "투표를 마치면 바꿀 수 없다" */
function lockedAfter(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]{1,12}?)[을를] (마치|끝내|확정하|제출하)면 (?:다시 )?(바꿀|고칠|수정할|취소할) 수 없다\.?$/);
  if (!m) return undefined;
  const [, what, end, can] = m;
  const done = { 마치: "마친", 끝내: "끝낸", 확정하: "확정한", 제출하: "제출한" }[end]!;
  return { axis: "정상", note: `${josa(what, "을", "를")} ${done} 뒤 ${can} 수 없음`, ask: `${josa(what, "을", "를")} ${done} 뒤 잘못 고른 것을 알게 되면`, points: [
    { label: "마치기 전", value: `${josa(what, "을", "를")} ${end}기 직전`, applies: true, expected: `${can} 수 있다` },
    { label: "마친 뒤", value: `${josa(what, "을", "를")} ${done} 뒤 다시 들어옴`, applies: false, expected: `내용은 볼 수 있어도 ${can} 수 없다` },
    { label: "뒤로 가기", value: `${josa(what, "을", "를")} ${done} 뒤 뒤로 가기를 눌러 다시 보냄`, applies: false, expected: "처음에 보낸 내용이 그대로 남는다" },
    { label: "두 기기", value: `두 기기에서 열어 두고 한쪽에서 ${josa(what, "을", "를")} ${done} 뒤 다른 쪽에서 보냄`, applies: false, expected: "처음에 보낸 내용이 그대로 남고, 두 번 세지 않는다" },
  ] };
}

/** "주식 1주마다 1표를 준다" */
function perShare(text: string): Situations | undefined {
  const m = text.match(/(\d+)주(?:마다|당) (\d+)표/);
  if (!m) return undefined;
  const [per, vote] = [Number(m[1]), Number(m[2])];
  return { axis: "경계값", note: `${per}주마다 ${vote}표`, ask: "의결권이 없는 주식(자기 주식, 우선주)을 가진 사람은", points: [
    { label: `${per}주`, value: `${per}주를 가진 사람`, applies: true, expected: `${vote}표이다` },
    { label: "많이 가짐", value: `${(per * 1234567).toLocaleString("ko-KR")}주를 가진 사람`, applies: true, expected: `${(vote * 1234567).toLocaleString("ko-KR")}표이다. 줄이거나 반올림하지 않는다` },
    { label: "0주", value: "주식을 모두 판 사람", applies: false, expected: "표가 없다" },
    { label: "합계", value: `${per * 3}주를 가진 사람과 ${per * 5}주를 가진 사람이 투표`, applies: true, expected: `모두 ${vote * 8}표로 센다. 사람 수로 세지 않는다` },
  ] };
}

/** "모든 안건에 답하지 않으면 제출할 수 없다" */
function needAll(text: string): Situations | undefined {
  const m = text.match(/^모든 ([가-힣]+)[에을를] (?:모두 )?(답하|고르|선택하|확인하|동의하)지 않으면 ([가-힣]+)할 수 없다/);
  if (!m) return undefined;
  const [, item, act, then] = m;
  const did = { 답하: "답함", 고르: "고름", 선택하: "선택함", 확인하: "확인함", 동의하: "동의함" }[act]!;
  const with_ = /하$/.test(act) && act !== "답하" ? josa(item, "을", "를") : act === "답하" ? `${item}에` : josa(item, "을", "를");
  return { axis: "정상", note: `모든 ${with_} ${did}`, ask: `빠뜨린 ${josa(item, "이", "가")} 있으면`, points: [
    { label: "하나 빠짐", value: `마지막 ${item} 하나만 빼고 ${did}`, applies: false, expected: `${then}되지 않는다` },
    { label: "가운데가 빠짐", value: `가운데 ${item} 하나만 빼고 ${did}`, applies: false, expected: `${then}되지 않는다` },
    { label: "하나도 안 함", value: `아무 ${item}에도 손대지 않음`, applies: false, expected: `${then}되지 않는다` },
    { label: "모두 함", value: `모든 ${with_} ${did}`, applies: true, expected: `${then}된다` },
  ] };
}

/** "총회 10일 전 오전 9시부터 총회 전날 오후 5시까지 할 수 있다" */
function openSpan(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+) (\d+)일 전 (오전|오후)?\s*(\d{1,2})시부터 (?:\1 )?(전날|당일) (오전|오후)?\s*(\d{1,2})시까지(?:만)?\s+([^."]*?)\s?수 있다\.?$/);
  if (!m) return undefined;
  const [, what, days, h1, a, last, h2, z, can] = m;
  const hour = (half: string | undefined, h: string) => Number(h) + (half === "오후" && Number(h) < 12 ? 12 : 0);
  const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
  const [open, close] = [hour(h1, a) * 60, hour(h2, z) * 60];
  if (!open) return undefined;
  return { axis: "경계값", note: `${what} ${days}일 전 ${clock(open)}부터 ${last} ${clock(close)}까지`, ask: `${what} 날짜가 미뤄지면`, points: [
    { label: "열리기 1분 전", value: `${what} ${days}일 전 ${clock(open - 1)}`, applies: false, expected: `${can} 수 없다` },
    { label: "열리는 시각", value: `${what} ${days}일 전 ${clock(open)}`, applies: true, expected: `${can} 수 있다` },
    { label: "그 사이의 새벽", value: `${what} ${Math.max(2, Number(days) - 1)}일 전 03:00`, applies: true, expected: `${can} 수 있다. 시각만 보고 막지 않는다` },
    { label: "닫히기 1분 전", value: `${what} ${last} ${clock(close - 1)}`, applies: true, expected: `${can} 수 있다` },
    { label: "닫힌 뒤", value: `${what} ${last} ${clock(close + 1)}`, applies: false, expected: `${can} 수 없다` },
    { label: "화면을 연 채 닫힘", value: `${what} ${last} ${clock(close - 1)}에 열고 ${clock(close + 1)}에 보냄`, applies: false, expected: "보내지지 않고, 보낸 것처럼 보이지 않는다" },
  ] };
}

/** "누가 어디에 투표했는지 관리자도 볼 수 없다" */
function secretVote(text: string): Situations | undefined {
  const m = text.match(/누가 (?:어디에|무엇에|누구에게|어떻게) ([가-힣]+)했는지 (?:[가-힣]+ )?([가-힣]+?)(?:도|조차) (?:볼|알) 수 없다/);
  if (!m) return undefined;
  const [, act, who] = m;
  return { axis: "정상", note: `누가 무엇에 ${act}했는지 숨김`, ask: `한 사람만 ${act}해서 합계만 보아도 알 수 있으면`, points: [
    { label: "화면", value: `${josa(who, "으로", "로")} 로그인해 ${act} 내역을 엶`, applies: false, expected: "사람과 고른 것이 함께 나오지 않는다" },
    { label: "내려받은 파일", value: `${josa(who, "이", "가")} 결과를 파일로 내려받음`, applies: false, expected: "사람과 고른 것이 함께 나오지 않는다" },
    { label: "응답과 기록", value: `${who} 화면의 네트워크 응답과 서버 기록`, applies: false, expected: "화면에서만 가린 것이 아니라, 응답과 기록에도 사람과 고른 것이 함께 없다" },
    { label: "참여 여부", value: `${josa(who, "이", "가")} 누가 ${act}했는지만 확인`, applies: true, open: true, expected: "참여했는지는 보이는지, 그것도 숨기는지 기록해 PM에게 확인한다" },
  ] };
}

/** "대리인은 위임장을 올리면 대신 투표할 수 있다" */
function proxyPaper(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] ([가-힣]+)[을를] (?:올리|내|제출하|첨부하)면 대신 ([가-힣]+)할 수 있다/);
  if (!m) return undefined;
  const [, who, paper, act] = m;
  return { axis: "정상", note: `${paper} 있는 ${who}`, ask: `본인과 ${josa(who, "이", "가")} 모두 ${act}하면`, points: [
    { label: "올리지 않음", value: `${josa(paper, "을", "를")} 올리지 않은 ${who}`, applies: false, expected: `대신 ${act}할 수 없다` },
    { label: "올림", value: `${josa(paper, "을", "를")} 올린 ${who}`, applies: true, expected: `대신 ${act}할 수 있다` },
    { label: "다른 사람 것", value: `${paper}에 적히지 않은 사람의 것을 ${act}`, applies: false, expected: `${act}되지 않는다` },
    { label: "둘 다 함", value: `본인이 ${act}한 뒤 ${josa(who, "이", "가")} 다시 ${act}`, applies: true, open: true, expected: "두 번 세지 않는다. 어느 쪽을 세는지 기록해 PM에게 확인한다" },
  ] };
}

/** "투표하지 않은 주주에게 마감 하루 전에 알림을 보낸다" */
function remindLeft(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)하지 않은 ([가-힣]+)에게(?:만)? ([가-힣]+) (하루|이틀|\d+일) 전에 (?:알림|안내|문자|메일)[을를]? (?:보낸다|보내 준다)/);
  if (!m) return undefined;
  const [, act, who, end, ahead] = m;
  return { axis: "정상", note: `${act}하지 않은 ${who}에게 ${end} ${ahead} 전`, points: [
    { label: "아직 안 함", value: `${end} ${ahead} 전까지 ${act}하지 않은 ${who}`, applies: true, expected: "한 번만 받는다" },
    { label: "이미 함", value: `${end} ${ahead} 전보다 먼저 ${act}한 ${who}`, applies: false, expected: "받지 않는다" },
    { label: "하다가 그만둠", value: `${josa(act, "을", "를")} 시작했지만 마치지 않은 ${who}`, applies: true, expected: "받는다. 시작한 것만으로 마친 사람으로 세지 않는다" },
    { label: "받은 뒤에 함", value: `알림을 누르고 들어온 ${who}`, applies: true, open: true, expected: `${act}하는 화면으로 바로 이어지는지 기록해 PM에게 확인한다` },
  ] };
}

/** "투표를 마친 뒤에도 마감 전까지 바꿀 수 있다" */
function changeUntil(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]{1,12}?)[을를] (마친|끝낸|제출한|보낸) (?:뒤|후)에도 ([가-힣]+) 전까지(?:는)? (?:다시 )?(바꿀|고칠|수정할) 수 있다/);
  if (!m) return undefined;
  const [, what, done, end, can] = m;
  return { axis: "정상", note: `${end} 전까지 ${can} 수 있음`, points: [
    { label: "마감 전", value: `${josa(what, "을", "를")} ${done} 뒤 ${end} 1분 전에 다시 보냄`, applies: true, expected: "바뀐 내용으로 저장된다" },
    { label: "마감 뒤", value: `${josa(what, "을", "를")} ${done} 뒤 ${end} 1분 뒤에 다시 보냄`, applies: false, expected: "바뀌지 않고, 앞서 보낸 내용이 남는다" },
    { label: "여러 번 바꿈", value: `${end} 전에 세 번 바꿈`, applies: true, expected: "마지막 내용만 남고 한 번으로 센다" },
    { label: "바꾸다가 나감", value: `고치다가 보내지 않고 나감`, applies: true, expected: "앞서 보낸 내용이 그대로 남는다" },
  ] };
}

/** "결과는 총회가 끝난 뒤 공개한다" */
function shownAfter(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]{1,12}?)[은는] ([가-힣]+)[이가] 끝난 (?:뒤|후)에?(?:만)? (?:공개한다|공개된다|보여 준다|볼 수 있다)/);
  if (!m) return undefined;
  const [, what, event] = m;
  return { axis: "정상", note: `${josa(event, "이", "가")} 끝난 뒤 ${what}`, ask: `${josa(event, "이", "가")} 도중에 취소되면`, points: [
    { label: "끝나기 전", value: `${josa(event, "이", "가")} 진행 중일 때 ${what} 화면을 엶`, applies: false, expected: `${josa(what, "이", "가")} 보이지 않는다. 중간 집계도 나오지 않는다` },
    { label: "주소로 들어감", value: `끝나기 전에 ${what} 주소를 직접 엶`, applies: false, expected: `${josa(what, "이", "가")} 보이지 않는다. 네트워크 응답에도 들어 있지 않다` },
    { label: "늦게 끝남", value: `${josa(event, "이", "가")} 예정한 시각을 넘겨 이어짐`, applies: false, expected: `끝날 때까지 ${josa(what, "이", "가")} 보이지 않는다` },
    { label: "끝난 뒤", value: `${josa(event, "이", "가")} 끝남`, applies: true, expected: `${josa(what, "이", "가")} 보인다` },
  ] };
}

/** "사다리차 비용은 5층까지 8만원이고, 한 층마다 1만원을 더한다" */
function stepFee(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+ (?:비용|요금|값))[은는이가] (\d+)(층|개|명|시간|장|박스)까지(?:는)? ([\d,]+)(만|천)?\s?원이(?:고|며),? (?:이후(?:로)? |그 뒤로 |넘으면 )?(?:한|1) ?\3마다 ([\d,]+)(만|천)?\s?원(?:씩|을) (?:더한다|추가한다|붙는다|더 받는다)/);
  if (!m) return undefined;
  const [, what, n, unit] = m;
  const top = Number(n);
  const won = (num: string, scale?: string) => Number(num.replace(/,/g, "")) * (scale === "만" ? 10000 : scale === "천" ? 1000 : 1);
  const [base, more] = [won(m[4], m[5]), won(m[6], m[7])];
  const say = (v: number) => `${v.toLocaleString("ko-KR")}원`;
  return { axis: "경계값", note: `${n}${unit}까지 ${say(base)}, 한 ${unit}마다 ${say(more)}`, points: [
    { label: `1${unit}`, value: `1${unit}`, applies: true, expected: `${josa(what, "이", "가")} ${say(base)}이다` },
    { label: `${top}${unit}`, value: `${top}${unit}`, applies: true, expected: `${josa(what, "이", "가")} ${say(base)}이다` },
    { label: `${top + 1}${unit}`, value: `${top + 1}${unit}`, applies: true, expected: `${josa(what, "이", "가")} ${say(base + more)}이다` },
    { label: `${top * 2}${unit}`, value: `${top * 2}${unit}`, applies: true, expected: `${josa(what, "이", "가")} ${say(base + more * top)}이다. 1${unit}부터가 아니라 ${top + 1}${unit}부터 더한다` },
  ] };
}

/** "신청하면 최대 5곳의 업체에서 견적을 받는다" */
function repliesUpTo(text: string): Situations | undefined {
  const m = text.match(/(신청|요청|등록|문의)하면 최대 (\d+)(곳|명|군데)의 ([가-힣]+)(?:에서|에게서|에게|한테) ([가-힣]+)[을를] 받는다/);
  if (!m) return undefined;
  const [, act, n, unit, who, what] = m;
  const top = Number(n);
  return { axis: "경계값", note: `${what} 최대 ${n}${unit}`, ask: `${josa(who, "이", "가")} 한 ${unit}도 ${josa(what, "을", "를")} 보내지 않으면`, points: [
    { label: "꽉 참", value: `${who} ${top}${unit}이 ${josa(what, "을", "를")} 보냄`, applies: true, expected: `${top}개가 모두 보인다` },
    { label: "하나 더 보냄", value: `${top}${unit}이 보낸 뒤 다른 ${josa(who, "이", "가")} 보냄`, applies: false, expected: `${top}개만 보인다` },
    { label: "동시에 보냄", value: `${top - 1}개일 때 두 ${unit}이 동시에 보냄`, applies: true, expected: `${top}개를 넘지 않는다` },
    { label: "적게 옴", value: `${who} 1${unit}만 보냄`, applies: true, expected: "1개가 바로 보인다. 다 찰 때까지 기다리지 않는다" },
    { label: "하나도 없음", value: `${act}한 뒤 아무 ${who}도 보내지 않음`, applies: true, open: true, expected: "기다리는 중인지, 끝난 것인지 기록해 PM에게 확인한다" },
  ] };
}

/** "손 없는 날에는 요금이 20% 오른다" */
function dayRaise(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+(?:날|일|철|연휴|주말|성수기))에는? ([가-힣 ]*?(?:요금|가격|비용|값))[이은]? (\d+)% (?:오른다|비싸다|할증된다|올려 받는다|더 받는다)/);
  if (!m) return undefined;
  const [, day, what, pct] = m;
  const won = `${(1000000 + 10000 * Number(pct)).toLocaleString("ko-KR")}원`;
  return { axis: "정상", note: `${day} ${what} ${pct}% 오름`, ask: `계약한 뒤 날짜를 ${josa(day, "으로", "로")} 바꾸면 오른 만큼 더 내는지에 따라`, points: [
    { label: "해당하는 날", value: `${what} 1,000,000원, ${day}`, applies: true, expected: `${won}이다` },
    { label: "보통 날", value: `${what} 1,000,000원, ${day}이 아닌 날`, applies: false, expected: "1,000,000원이다" },
    { label: "날짜를 바꿈", value: `보통 날로 견적을 받은 뒤 ${josa(day, "으로", "로")} 바꿈`, applies: true, expected: `바뀐 금액 ${josa(won, "이", "가")} 보이고, 고객이 확인하기 전에 확정되지 않는다` },
  ] };
}

/** "5톤 트럭 한 대를 넘는 짐은 방문 견적만 가능하다" */
function overOne(text: string): Situations | undefined {
  const m = text.match(/([가-힣\d]+(?: [가-힣]+)?) (?:한|1) ?(대|개|칸|장)를? 넘는 ([가-힣]+)[은는] ([가-힣 ]+)만 (?:가능하다|된다|할 수 있다|받는다)/);
  if (!m) return undefined;
  const [, base, unit, what, only] = m;
  return { axis: "경계값", note: `${base} 한 ${unit}를 넘는 ${what}`, ask: `${what}의 양을 잘못 적어 당일에 넘치면`, points: [
    { label: "꼭 한 만큼", value: `${base} 한 ${unit}에 꽉 차는 ${what}`, applies: false, expected: `${only}이 아니어도 된다` },
    { label: "조금 넘음", value: `${base} 한 ${unit}보다 상자 하나만큼 많은 ${what}`, applies: true, expected: `${only}만 고를 수 있다` },
    { label: "줄임", value: `${josa(what, "을", "를")} 줄여 한 ${unit} 안으로 고침`, applies: false, expected: `다시 다른 방법도 고를 수 있다` },
    { label: "늘림", value: `이미 ${josa(only, "이", "가")} 아닌 방법으로 ${only.includes("견적") ? "견적을 받은" : "신청한"} 뒤 ${josa(what, "을", "를")} 늘려 넘김`, applies: true, open: true, expected: "앞의 것이 그대로 남는지 기록해 PM에게 확인한다" },
  ] };
}

/** "계약금은 총액의 10%이고 나머지는 이사 당일에 낸다" */
function depositRest(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (?:총액|전체 금액|총 금액|대금)의 (\d+)%이고,? 나머지는 ([가-힣 ]+?)에 (?:낸다|결제한다|치른다)/);
  if (!m || Number(m[2]) >= 100) return undefined;
  const [, what, pct, when] = m;
  const part = (all: number) => (all * Number(pct)) / 100;
  const say = (v: number) => `${v.toLocaleString("ko-KR")}원`;
  return { axis: "경계값", note: `${what} ${pct}%, 나머지는 ${when}`, ask: `계약한 뒤 총액이 바뀌면 ${josa(what, "을", "를")} 다시 계산하는지에 따라`, points: [
    { label: "나누어떨어짐", value: "총액 1,000,000원", applies: true, expected: `${josa(what, "이", "가")} ${say(part(1000000))}이고, 나머지는 ${say(1000000 - part(1000000))}이다` },
    { label: "끝수가 생김", value: "총액 999,999원", applies: true, expected: `${josa(what, "과", "와")} 나머지를 더하면 꼭 999,999원이다. ${what}의 끝수를 올리는지 버리는지 기록한다` },
    { label: "나머지를 내지 않음", value: `${when}이 지났는데 나머지를 내지 않음`, applies: false, expected: "다 낸 것으로 나오지 않고, 남은 금액이 보인다" },
  ] };
}

/** "2일 전까지 취소하면 계약금을 돌려준다. 하루 전에 취소하면 돌려주지 않는다" */
function refundOrNot(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+) (\d+)일 전까지 취소하면 ([가-힣]+)[을를] 돌려준다\. (하루|1일) 전에 취소하면 돌려주지 않는다/);
  if (!m || m[2] !== "2") return undefined;
  const [, what, , money] = m;
  return { axis: "경계값", note: `${what} 2일 전까지 ${money} 돌려줌`, ask: `${what} 당일에 취소하면`, points: [
    { label: "3일 전", value: `${what} 3일 전에 취소`, applies: true, expected: `${josa(money, "을", "를")} 돌려받는다` },
    { label: "2일 전 밤", value: `${what} 2일 전 23:59에 취소`, applies: true, expected: `${josa(money, "을", "를")} 돌려받는다. 시각이 아니라 날짜로 센다` },
    { label: "하루 전 0시", value: `${what} 하루 전 00:00에 취소`, applies: false, expected: `${josa(money, "을", "를")} 돌려받지 못한다. 취소하기 전에 그것을 알 수 있다` },
    { label: "당일", value: `${what} 당일에 취소`, applies: false, open: true, expected: "취소되는지와 더 내야 하는 돈이 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "업체가 당일에 취소하면 계약금의 두 배를 돌려준다" */
function payDouble(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] (?:([가-힣]+)에 )?취소하면 ([가-힣]+)의 (두|세|2|3) ?배를 (?:돌려준다|물어 준다|배상한다|환불한다)/);
  if (!m) return undefined;
  const [, who, when, money, x] = m;
  const times = x === "세" || x === "3" ? 3 : 2;
  const on = when ? `${when}에 ` : "";
  return { axis: "정상", note: `${josa(who, "이", "가")} 취소하면 ${money} ${times}배`, ask: `${money}보다 더 주는 돈을 누가 언제 보내는지에 따라`, points: [
    { label: `${who} 취소`, value: `${money} 100,000원, ${josa(who, "이", "가")} ${on}취소`, applies: true, expected: `고객이 모두 ${(100000 * times).toLocaleString("ko-KR")}원을 받는다` },
    { label: "고객 취소", value: `${money} 100,000원, 고객이 ${on}취소`, applies: false, expected: `${times}배를 받지 않는다` },
    { label: `${who}의 부탁으로 고객이 누름`, value: `${josa(who, "이", "가")} 고객에게 대신 취소해 달라고 함`, applies: false, open: true, expected: "고객이 취소하기 전에, 받는 돈이 달라진다는 것을 알 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "이사 날짜는 한 번만 바꿀 수 있다" */
function changeOnce(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]{2,14}?)[은는] (한|두|세) 번만 (바꿀|변경할|고칠|수정할) 수 있다\.?$/);
  if (!m) return undefined;
  const [, what, count, can] = m;
  const n = ["한", "두", "세"].indexOf(count) + 1;
  const nth = ["첫", "두", "세", "네"];
  return { axis: "경계값", note: `${what} ${count} 번만 ${can} 수 있음`, ask: `${nth[n]} 번째로 바꾸려고 하면`, points: [
    { label: `${nth[n - 1]} 번째`, value: `${josa(what, "을", "를")} ${nth[n - 1]} 번째로 바꿈`, applies: true, expected: "바뀐다" },
    { label: `${nth[n]} 번째`, value: `${josa(what, "을", "를")} ${nth[n]} 번째로 바꿈`, applies: false, expected: "바뀌지 않고 앞의 것이 남는다" },
    { label: "바꾸다가 그만둠", value: `${josa(what, "을", "를")} 고르다가 저장하지 않고 나감`, applies: true, expected: "바꾼 횟수로 세지 않는다" },
    { label: "같은 것으로 저장", value: `${josa(what, "을", "를")} 지금과 같은 것으로 저장`, applies: true, open: true, expected: "바꾼 횟수로 세는지 기록해 PM에게 확인한다" },
  ] };
}

/** "파손 신고는 이사 후 14일 안에 사진과 함께 해야 한다" */
function claimWith(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]{2,12}?)[은는] ([가-힣]+) (?:후|뒤) (\d+)일 (?:안에|이내에) ([가-힣]+)[과와] 함께 (?:해야|내야|보내야) 한다/);
  if (!m) return undefined;
  const [, what, from, n, proof] = m;
  return { axis: "경계값", note: `${from} 후 ${n}일 안에 ${josa(proof, "과", "와")} 함께`, ask: `${n}일이 지난 뒤에 ${josa(what, "을", "를")} 하면`, points: [
    { label: `${n}일째`, value: `${from} 후 ${n}일째 23:59, ${proof} 있음`, applies: true, expected: "접수된다" },
    { label: `${Number(n) + 1}일째`, value: `${from} 후 ${Number(n) + 1}일째 00:00, ${proof} 있음`, applies: false, expected: "접수되지 않는다" },
    { label: `${proof} 없음`, value: `${from} 후 1일째, ${proof} 없음`, applies: false, expected: `접수되지 않고, ${josa(proof, "이", "가")} 필요하다는 것을 알 수 있다` },
    { label: "올리다가 끊김", value: `${josa(proof, "을", "를")} 올리는 도중에 인터넷이 끊김`, applies: false, expected: `${proof} 없이 접수되지 않는다` },
  ] };
}

/** "업체 전화번호는 계약한 뒤에만 보인다" */
function onlyAfter(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]{2,14}?)[은는] ([가-힣]+)한 (?:뒤|후)에만 (?:보인다|보여 준다|볼 수 있다|공개된다|공개한다)/);
  if (!m) return undefined;
  const [, what, act] = m;
  return { axis: "정상", note: `${act}한 뒤에만 ${what}`, ask: `${josa(act, "을", "를")} 취소한 뒤에도 ${josa(what, "이", "가")} 보이는지에 따라`, points: [
    { label: `${act} 전`, value: `${act}하기 전에 화면을 엶`, applies: false, expected: `${josa(what, "이", "가")} 보이지 않는다` },
    { label: `${act} 전 응답`, value: `${act}하기 전 화면의 네트워크 응답`, applies: false, expected: `가려진 채 들어 있는 것이 아니라, ${josa(what, "이", "가")} 아예 들어 있지 않다` },
    { label: `${act} 뒤`, value: `${act}한 뒤 화면을 엶`, applies: true, expected: `${josa(what, "이", "가")} 보인다` },
    { label: `다른 곳과 ${act}`, value: `다른 곳과 ${act}한 사람`, applies: false, expected: `${act}한 곳의 것만 보인다` },
    { label: "다른 사람", value: `${act}하지 않은 사람이 주소를 받아 엶`, applies: false, expected: `${josa(what, "이", "가")} 보이지 않는다` },
  ] };
}

/** "이사를 마친 고객만 후기를 쓸 수 있다" */
function doneOnly(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[을를] (마친|끝낸|받은|완료한) ([가-힣]+)만 ([가-힣]+)[을를] (쓸|남길|작성할|올릴) 수 있다/);
  if (!m) return undefined;
  const [, act, did, who, what, can] = m;
  return { axis: "정상", note: `${josa(act, "을", "를")} ${did} ${who}만 ${what}`, ask: `${josa(what, "을", "를")} 몇 번까지, 언제까지 쓸 수 있는지에 따라`, points: [
    { label: `${did} ${who}`, value: `${josa(act, "을", "를")} ${did} ${who}`, applies: true, expected: `${josa(what, "을", "를")} ${can} 수 있다` },
    { label: "예약만 함", value: `${act} 날짜가 아직 오지 않은 ${who}`, applies: false, expected: `${josa(what, "을", "를")} ${can} 수 없다` },
    { label: "취소함", value: `${josa(act, "을", "를")} 취소한 ${who}`, applies: false, expected: `${josa(what, "을", "를")} ${can} 수 없다` },
    { label: "남의 것", value: `다른 사람의 ${act} 번호로 ${what} 쓰기 주소를 엶`, applies: false, expected: `${josa(what, "을", "를")} ${can} 수 없다` },
  ] };
}

/** "기본 이용 시간은 2시간이고, 넘으면 10분마다 1,000원을 더 받는다" */
function overtimeFee(text: string): Situations | undefined {
  const m = text.match(/(\d+)(시간|분)이고,? (?:이후|넘으면|초과하면|지나면)(?:에는|는)? (\d+)분(?:마다|당) ([\d,]+)원[을씩]* (?:더 받는다|추가한다|더한다|더 낸다|붙는다)/);
  if (!m) return undefined;
  const base = Number(m[1]) * (m[2] === "시간" ? 60 : 1);
  const [step, fee] = [Number(m[3]), Number(m[4].replace(/,/g, ""))];
  const time = (min: number) => [Math.floor(min / 60) && `${Math.floor(min / 60)}시간`, min % 60 && `${min % 60}분`].filter(Boolean).join(" ");
  const won = (n: number) => `${(fee * n).toLocaleString("ko-KR")}원`;
  return { axis: "경계값", note: `${time(base)}까지 기본, ${step}분마다 ${won(1)}`, points: [
    { label: "꼭 기본 시간", value: `${time(base)} 이용`, applies: true, expected: "더 받지 않는다" },
    { label: "한 단위 넘음", value: `${time(base + step)} 이용`, applies: true, expected: `${josa(won(1), "을", "를")} 더 받는다` },
    { label: "세 단위 넘음", value: `${time(base + step * 3)} 이용`, applies: true, expected: `${josa(won(3), "을", "를")} 더 받는다. 처음부터가 아니라 ${josa(time(base), "을", "를")} 넘은 만큼만 센다` },
    { label: "단위를 못 채움", value: `${time(base + 1)} 이용`, applies: true, open: true, expected: `더 받지 않는지, ${josa(won(1), "을", "를")} 받는지 기록해 PM에게 확인한다` },
  ] };
}

/** "어린이는 보호자와 함께 와야 입장할 수 있다" */
function withGuardian(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] ([가-힣]+)[과와] (?:함께|같이) (?:와야|있어야|들어와야|타야)(?:만)? ([가-힣]+)할 수 있다/);
  if (!m) return undefined;
  const [, kid, adult, act] = m;
  return { axis: "정상", note: `${josa(adult, "과", "와")} 함께 온 ${kid}`, ask: `${act}한 뒤 ${josa(adult, "이", "가")} 먼저 나가면`, points: [
    { label: "함께 옴", value: `${josa(adult, "과", "와")} 함께 온 ${kid}`, applies: true, expected: `${act}할 수 있다` },
    { label: "혼자 옴", value: `혼자 온 ${kid}`, applies: false, expected: `${act}할 수 없다` },
    { label: "형제끼리 옴", value: `나이가 더 많은 ${josa(kid, "과", "와")} 둘이 온 ${kid}`, applies: false, expected: `${act}할 수 없다. 다른 ${josa(kid, "을", "를")} ${josa(adult, "으로", "로")} 세지 않는다` },
    { label: `${adult}만 옴`, value: `${kid} 없이 온 ${adult}`, applies: true, open: true, expected: `${act}할 수 있는지 기록해 PM에게 확인한다` },
  ] };
}

/** "보호자 한 명이 어린이 세 명까지 데려올 수 있다" */
function perGuardian(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+) (?:한|1) ?명[이당]? ([가-힣]+)[을를]? (한|두|세|네|다섯|\d+) ?명까지(?:만)? ([가-힣 ]+?) 수 있다/);
  if (!m) return undefined;
  const [, adult, kid, count, can] = m;
  const n = Number(count) || ["한", "두", "세", "네", "다섯"].indexOf(count) + 1;
  return { axis: "경계값", note: `${adult} 1명에 ${kid} ${n}명까지`, ask: `${kid} ${n + 1}명을 데려오면`, points: [
    { label: `${n}명`, value: `${adult} 1명, ${kid} ${n}명`, applies: true, expected: `${can} 수 있다` },
    { label: `${n + 1}명`, value: `${adult} 1명, ${kid} ${n + 1}명`, applies: false, expected: `${can} 수 없다` },
    { label: `${adult} 두 명`, value: `${adult} 2명, ${kid} ${n * 2}명`, applies: true, expected: `${can} 수 있다. ${adult} 수만큼 늘어난다` },
    { label: `${adult} 두 명, 한 명 넘음`, value: `${adult} 2명, ${kid} ${n * 2 + 1}명`, applies: false, expected: `${can} 수 없다` },
    { label: "나중에 더 옴", value: `${adult} 1명, ${kid} ${n}명이 있는데 ${josa(kid, "이", "가")} 1명 더 옴`, applies: false, expected: `앞서 온 ${n}명까지 세어 ${can} 수 없다` },
  ] };
}

/** "12개월 미만 아기는 무료이다" */
function babyFree(text: string): Situations | undefined {
  const m = text.match(/(\d+)개월 미만(?:의)? ([가-힣]+)[은는] (?:요금이 )?(?:무료|공짜)/);
  if (!m) return undefined;
  const [, n, who] = m;
  return { axis: "경계값", note: `${n}개월 미만 무료`, ask: `나이를 무엇으로 확인하는지에 따라`, points: [
    { label: `${n}개월이 되기 하루 전`, value: `내일 ${n}개월이 되는 ${who}`, applies: true, expected: "무료이다" },
    { label: `${n}개월이 되는 날`, value: `오늘 ${n}개월이 된 ${who}`, applies: false, expected: "요금을 받는다" },
    { label: "예약한 뒤 자람", value: `예약할 때는 ${n}개월이 안 됐고, 오는 날 ${n}개월을 넘긴 ${who}`, applies: false, open: true, expected: "예약한 날과 오는 날 가운데 어느 쪽 나이로 세는지 기록해 PM에게 확인한다" },
    { label: "함께 온 사람", value: `${josa(who, "과", "와")} 함께 온 손위 형제`, applies: false, expected: "요금을 받는다" },
  ] };
}

/** "미끄럼 방지 양말이 없으면 매장에서 사야 한다" */
function buyIfNone(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]{2,14}?)[이가] 없으면 (?:([가-힣]+)에서 )?(?:사야|빌려야|구매해야|대여해야) 한다/);
  if (!m) return undefined;
  const [, what] = m;
  const get = /빌려|대여/.test(text) ? "빌리" : "사";
  return { axis: "정상", note: `${josa(what, "이", "가")} 없으면 ${get === "사" ? "삼" : "빌림"}`, ask: `${josa(what, "이", "가")} 다 떨어지면`, points: [
    { label: "가져옴", value: `${josa(what, "을", "를")} 가져온 사람`, applies: false, expected: `${get}지 않아도 된다` },
    { label: "없음", value: `${josa(what, "이", "가")} 없는 사람`, applies: true, expected: `${get}지 않으면 들어갈 수 없다` },
    { label: "여럿 가운데 하나만 없음", value: `세 명 가운데 한 명만 ${josa(what, "이", "가")} 없음`, applies: true, expected: "1개 값만 더해진다" },
  ] };
}

/** "안전 동의서는 1년에 한 번 쓴다" */
function onceAYear(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]{2,14}?)[은는] (1년|일 년|한 해|6개월)에 한 번(?:만)? (쓴다|작성한다|받는다|갱신한다|제출한다)/);
  if (!m) return undefined;
  const [, what, span, does] = m;
  return { axis: "경계값", note: `${what} ${span}에 한 번`, ask: `${josa(what, "을", "를")} 쓴 사람이 아닌 다른 사람이 데려오면`, points: [
    { label: "처음", value: `${josa(what, "을", "를")} 쓴 적 없는 사람`, applies: true, expected: `${josa(what, "을", "를")} ${does}` },
    { label: `${span}이 안 됨`, value: `쓴 지 ${span}이 되기 하루 전`, applies: false, expected: `다시 쓰지 않아도 된다` },
    { label: `${span}이 지남`, value: `쓴 지 ${span}이 지난 다음 날`, applies: true, expected: `${josa(what, "을", "를")} 다시 ${does}` },
    { label: "내용이 바뀜", value: `${span}이 안 됐는데 ${what} 내용이 바뀜`, applies: true, open: true, expected: "다시 받는지 기록해 PM에게 확인한다" },
  ] };
}

/** "나갔다가 30분 안에 돌아오면 다시 입장할 수 있다" */
function comeBack(text: string): Situations | undefined {
  const m = text.match(/나갔다가 (\d+)(분|시간) (?:안에|이내에) (?:돌아오면|들어오면|다시 오면) (?:다시 |무료로 )?([가-힣]+)할 수 있다/);
  if (!m) return undefined;
  const [, n, unit, act] = m;
  return { axis: "경계값", note: `나간 뒤 ${n}${unit} 안에 돌아옴`, ask: `나가 있는 동안에도 이용 시간이 흐르는지에 따라`, points: [
    { label: `${n}${unit}이 되기 1초 전`, value: `나간 지 ${n}${unit}이 되기 1초 전에 돌아옴`, applies: true, expected: `돈을 더 내지 않고 ${act}할 수 있다` },
    { label: `${n}${unit}이 지남`, value: `나간 지 ${n}${unit}에서 1초가 지나 돌아옴`, applies: false, expected: `전에 산 것으로는 ${act}할 수 없다` },
    { label: "여러 번 나감", value: `${n}${unit} 안에 돌아온 뒤 다시 나감`, applies: true, open: true, expected: `다시 나간 때부터 ${n}${unit}을 세는지 기록해 PM에게 확인한다` },
    { label: "다른 사람이 옴", value: "나간 사람의 표를 받아 온 다른 사람", applies: false, expected: `${act}할 수 없다` },
  ] };
}

/** "음료 쿠폰은 입장한 날에만 쓸 수 있다" */
function dayOnly(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]{2,14}?)[은는] ([가-힣]+)한 (?:날|당일)에만 (?:쓸|사용할) 수 있다/);
  if (!m) return undefined;
  const [, what, act] = m;
  return { axis: "경계값", note: `${act}한 날에만 ${what}`, ask: `쓰지 못한 ${josa(what, "을", "를")} 돌려주는지에 따라`, points: [
    { label: "그날", value: `${act}한 날 23:59`, applies: true, expected: `${josa(what, "을", "를")} 쓸 수 있다` },
    { label: "다음 날", value: `${act}한 다음 날 00:00`, applies: false, expected: `${josa(what, "을", "를")} 쓸 수 없다` },
    { label: `${act}하기 전`, value: `${act}하기 전에 ${josa(what, "을", "를")} 내밂`, applies: false, expected: `${josa(what, "을", "를")} 쓸 수 없다` },
    { label: "두 번 씀", value: `이미 쓴 ${josa(what, "을", "를")} 캡처한 화면으로 다시 내밂`, applies: false, expected: "쓸 수 없다" },
  ] };
}

/** "정원이 차면 대기 번호를 준다" */
function waitNumber(text: string): Situations | undefined {
  if (!/(?:정원|자리|인원)[이가] (?:차|꽉 차|다 차)면 (?:대기 번호|대기표|번호표)를 (?:준다|발급한다|나눠 준다|받는다)/.test(text)) return undefined;
  return { axis: "정상", note: "정원이 차면 대기 번호", ask: "불렀는데 오지 않으면", points: [
    { label: "한 자리 남음", value: "정원에서 1명 모자람", applies: false, expected: "바로 들어가고, 대기 번호를 받지 않는다" },
    { label: "꽉 참", value: "정원이 꽉 찬 뒤 온 사람", applies: true, expected: "대기 번호를 받는다" },
    { label: "한 명이 나감", value: "대기 1번과 2번이 있을 때 한 명이 나감", applies: true, expected: "1번만 부른다" },
    { label: "일행이 더 많음", value: "대기 1번은 3명 일행인데 한 자리만 남", applies: true, open: true, expected: "1번을 기다리게 하는지, 2번을 먼저 부르는지 기록해 PM에게 확인한다" },
    { label: "동시에 옴", value: "한 자리가 남았을 때 두 사람이 동시에 신청", applies: true, expected: "한 사람만 들어가고 다른 사람은 대기 번호를 받는다. 같은 번호를 두 사람이 받지 않는다" },
  ] };
}

/** "물건은 7일 동안 역에서 보관한 뒤 경찰서로 넘긴다" */
function keepThenMove(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]{1,12}?)[은는] (\d+)(일|주|개월) 동안 (?:([가-힣]+)에서 )?보관한 (?:뒤|후) ([가-힣]+)(?:으로|로|에) (?:넘긴다|보낸다|옮긴다|이관한다)/);
  if (!m) return undefined;
  const [, what, n, unit, here = "처음 있던 곳", next] = m;
  return { axis: "경계값", note: `${n}${unit} 보관한 뒤 ${josa(next, "으로", "로")} 넘김`, ask: `들어온 날을 첫날로 세는지에 따라`, points: [
    { label: `${n}${unit}이 되기 하루 전`, value: `들어온 지 ${n}${unit}이 되기 하루 전`, applies: false, expected: `${here}에 있고, 찾으러 가면 받을 수 있다` },
    { label: `${n}${unit}이 지남`, value: `들어온 지 ${n}${unit}이 지난 다음 날`, applies: true, expected: `${next}에 있다고 나온다. ${here}에 있다고 남아 있지 않다` },
    { label: "그 사이에 찾아감", value: `${n}${unit} 안에 주인이 찾아간 ${what}`, applies: false, expected: `${josa(next, "으로", "로")} 넘기지 않는다` },
    { label: "넘기는 날에 찾으러 감", value: `${here}에서 ${josa(next, "으로", "로")} 넘기는 날에 주인이 찾으러 감`, applies: true, open: true, expected: "어디로 가야 하는지 알 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "잃어버린 날과 노선을 입력해야 신고할 수 있다" */
function bothInputs(text: string): Situations | undefined {
  // 지난 일의 날짜일 때만 내일이 틀린 값이다
  const m = text.match(/^((?:잃어버린|산|받은|다친|태어난|들어온) 날(?:짜)?)[과와] ([가-힣 ]{1,10}?)[을를] (?:모두 )?(입력|선택|작성)해야 (?:만 )?([가-힣]+)할 수 있다/);
  if (!m) return undefined;
  const [, one, two, how, act] = m;
  return { axis: "정상", note: `${josa(one, "과", "와")} ${josa(two, "을", "를")} 모두 ${how}`, ask: `${josa(one, "을", "를")} 정확히 모르면`, points: [
    { label: "둘 다", value: `${josa(one, "과", "와")} ${josa(two, "을", "를")} ${how}`, applies: true, expected: `${act}된다` },
    { label: `${one} 없음`, value: `${two}만 ${how}`, applies: false, expected: `${act}되지 않고, ${josa(one, "이", "가")} 빠졌다는 것을 알 수 있다` },
    { label: `${two} 없음`, value: `${one}만 ${how}`, applies: false, expected: `${act}되지 않고, ${josa(two, "이", "가")} 빠졌다는 것을 알 수 있다` },
    { label: "아직 오지 않은 날", value: `${one}에 내일 날짜를 넣음`, applies: false, expected: `${act}되지 않는다` },
  ] };
}

/** "비슷한 물건이 들어오면 신고한 사람에게 알린다" */
function similarFound(text: string): Situations | undefined {
  const m = text.match(/(비슷한|같은) ([가-힣]+)[이가] (?:들어오|나오|등록되|올라오)면 ([가-힣]+)한 사람에게 (?:알린다|알려 준다|알림을 보낸다)/);
  if (!m) return undefined;
  const [, , what, act] = m;
  return { axis: "정상", note: `비슷한 ${josa(what, "이", "가")} 들어오면 알림`, ask: `무엇이 같아야 비슷한 ${josa(what, "으로", "로")} 보는지에 따라`, points: [
    { label: "모두 같음", value: `종류, 색, 날짜, 장소가 모두 같은 ${what}`, applies: true, expected: "한 번만 알린다" },
    { label: "종류가 다름", value: `장소와 날짜는 같지만 종류가 다른 ${what}`, applies: false, expected: "알리지 않는다" },
    { label: `${act}보다 먼저 들어옴`, value: `어제 들어온 ${josa(what, "을", "를")} 오늘 ${act}`, applies: true, open: true, expected: `이미 있는 ${josa(what, "을", "를")} 바로 알려 주는지 기록해 PM에게 확인한다` },
    { label: "이미 찾음", value: `${josa(act, "을", "를")} 끝낸 사람`, applies: false, expected: "알리지 않는다" },
    { label: "여러 개가 들어옴", value: `비슷한 ${josa(what, "이", "가")} 하루에 10개 들어옴`, applies: true, open: true, expected: "열 번 알리는지 묶어서 알리는지 기록해 PM에게 확인한다" },
  ] };
}

/** "지갑과 휴대폰은 목록에 사진 대신 "직접 문의"라고 표시한다" */
function hiddenPhoto(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[과와] ([가-힣]+)[은는] (?:([가-힣]+)에 )?사진 대신 "([^"]+)"[이]?라고 (?:표시한다|보여 준다|나온다)/);
  if (!m) return undefined;
  const [, a, b, , label] = m;
  return { axis: "정상", note: `${josa(a, "과", "와")} ${josa(b, "은", "는")} 사진 대신 "${label}"`, points: [
    { label: a, value: `${a} 하나를 등록`, applies: true, expected: `사진이 없고 "${label}"만 보인다` },
    { label: b, value: `${b} 하나를 등록`, applies: true, expected: `사진이 없고 "${label}"만 보인다` },
    { label: "그 밖의 것", value: `우산 하나를 사진과 함께 등록`, applies: false, expected: `사진이 보이고 "${label}"라는 글은 보이지 않는다` },
    { label: "다른 화면", value: `${a}의 상세 화면, 검색 결과, 알림`, applies: true, expected: "어디에도 사진이 보이지 않는다" },
    { label: "응답", value: `${josa(a, "이", "가")} 있는 화면의 네트워크 응답`, applies: true, expected: "사진 주소가 들어 있지 않다" },
  ] };
}

/** "물건을 찾을 때 신분증을 보여 줘야 한다" */
function showId(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[을를] ([가-힣]+) 때(?:는|에는)? (신분증|주민등록증|여권|운전면허증)[을를] (?:보여 줘야|제시해야|확인해야|내야) 한다/);
  if (!m) return undefined;
  const [, what, , card] = m;
  return { axis: "정상", note: `${josa(what, "을", "를")} 찾을 때 ${card}`, ask: `${josa(card, "이", "가")} 없는 어린이나 외국인은`, points: [
    { label: "본인", value: `등록한 이름과 같은 ${card}`, applies: true, expected: "받을 수 있다" },
    { label: `${card} 없음`, value: `${josa(card, "을", "를")} 가져오지 않음`, applies: false, expected: "받을 수 없다" },
    { label: "이름이 다름", value: `등록한 이름과 다른 ${card}`, applies: false, expected: "받을 수 없다" },
    { label: "잃어버린 것이 신분증", value: `${josa(card, "을", "를")} 잃어버려 찾으러 온 사람`, applies: true, open: true, expected: "무엇으로 본인을 확인하는지 기록해 PM에게 확인한다" },
    { label: "확인한 뒤 남는 것", value: `${josa(card, "을", "를")} 확인한 뒤의 기록`, applies: true, open: true, expected: `${card} 번호나 사진이 남는지 기록해 PM에게 확인한다` },
  ] };
}

/** "다른 사람이 대신 찾으려면 위임 번호 6자리를 알려 줘야 한다" */
function proxyCode(text: string): Situations | undefined {
  const m = text.match(/대신 ([가-힣]+)려면 ([가-힣 ]{1,8}? ?번호) (\d+)자리를 (?:알려 줘야|입력해야|보여 줘야|말해야) 한다/);
  if (!m) return undefined;
  const [, , code, n] = m;
  const digits = "1234567890".slice(0, Number(n));
  return { axis: "경계값", note: `${code} ${n}자리`, ask: `${josa(code, "을", "를")} 여러 번 틀리면`, points: [
    { label: "맞는 번호", value: `발급받은 ${code} ${n}자리`, applies: true, expected: "대신 받을 수 있다" },
    { label: "한 자리 모자람", value: `앞의 ${Number(n) - 1}자리만 알려 줌`, applies: false, expected: "받을 수 없다" },
    { label: "틀린 번호", value: `${n}자리는 맞지만 발급하지 않은 번호 ${digits}`, applies: false, expected: "받을 수 없다" },
    { label: "다른 물건의 번호", value: `다른 물건에 발급한 ${code}`, applies: false, expected: "받을 수 없다" },
    { label: "다시 씀", value: `이미 한 번 쓴 ${code}`, applies: false, expected: "받을 수 없다" },
    { label: "0으로 시작", value: `0으로 시작하는 ${code}`, applies: true, expected: `앞의 0이 사라지지 않고 ${n}자리로 보이고, 그대로 통한다` },
  ] };
}

/** "음식물은 당일에 버린다" */
function sameDayDrop(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]{1,10}?)[은는] (?:들어온 )?당일에 (버린다|폐기한다)/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "경계값", note: `${josa(what, "은", "는")} 당일에 버림`, ask: `${josa(what, "을", "를")} 버리기 전에 주인에게 알리는지에 따라`, points: [
    { label: "그날 찾으러 옴", value: `${josa(what, "이", "가")} 들어온 날 버리기 전에 주인이 옴`, applies: false, expected: "받을 수 있다" },
    { label: "다음 날", value: `${josa(what, "이", "가")} 들어온 다음 날`, applies: true, expected: "버렸다고 나온다. 찾을 수 있는 것으로 나오지 않는다" },
    { label: "늦은 밤에 들어옴", value: `23:50에 들어온 ${what}`, applies: true, open: true, expected: "그날 안에 버리는지 다음 날 버리는지 기록해 PM에게 확인한다" },
    { label: "다른 것과 함께 있음", value: `가방 안에 ${josa(what, "이", "가")} 함께 있음`, applies: true, expected: `${what}만 버리고 가방은 보관한다` },
  ] };
}

/** "택배로 받으면 배송비는 받는 사람이 낸다" */
function payOnArrival(text: string): Situations | undefined {
  const m = text.match(/^(택배|퀵|우편)(?:으로|로) (?:받으면|보내면) (배송비|요금|운임)[은는] (받는|보내는) 사람이 낸다/);
  if (!m) return undefined;
  const [, by, fee, who] = m;
  return { axis: "정상", note: `${josa(by, "으로", "로")} 받을 때 ${fee}`, ask: `${josa(fee, "을", "를")} 내지 않거나 받는 사람이 없으면`, points: [
    { label: by, value: `${josa(by, "으로", "로")} 받기를 고름`, applies: true, expected: `${josa(fee, "을", "를")} ${who} 사람이 낸다는 것과 금액이 신청하기 전에 보인다` },
    { label: "직접 받음", value: "직접 가서 받기를 고름", applies: false, expected: `${josa(fee, "이", "가")} 붙지 않는다` },
    { label: "방법을 바꿈", value: `${josa(by, "을", "를")} 골랐다가 직접 받기로 바꿈`, applies: false, expected: `${josa(fee, "이", "가")} 사라진다` },
  ] };
}

/** "예약 2시간 전까지 무료로 취소할 수 있다" */
function freeCancelBy(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+) (\d+)(분|시간|일) 전까지(?:는)? (?:무료로|수수료 없이) (취소|변경)할 수 있다/);
  if (!m) return undefined;
  const [, what, n, unit, act] = m;
  return { axis: "경계값", note: `${n}${unit} 전까지 무료 ${act}`, ask: `${n}${unit} 전을 지나 ${act}하면 수수료가 얼마인지, 아예 ${act}할 수 없는지에 따라`, points: [
    { label: `꼭 ${n}${unit} 전`, value: `${what} 꼭 ${n}${unit} 전에 ${act}`, applies: true, expected: `${act}되고 수수료가 0원이다` },
    { label: `${n}${unit} 전보다 이름`, value: `${what}하자마자 ${act}`, applies: true, expected: `${act}되고 수수료가 0원이다` },
    { label: `${n}${unit} 전을 지남`, value: `${what} ${n}${unit} 전에서 1분 지나 ${act}`, applies: false, expected: `무료로 ${act}되지 않는다` },
    { label: "화면을 열어 둔 사이에 지남", value: `무료일 때 화면을 열고 ${n}${unit} 전이 지난 뒤 ${josa(act, "을", "를")} 누름`, applies: false, expected: `무료로 ${act}되지 않는다` },
  ] };
}

/** "정비 예약은 30분 단위로 받는다" */
function bookGrid(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]*예약)[은는] (\d+)분 단위로 (?:받는다|한다|잡는다|할 수 있다)/);
  if (!m || 60 % Number(m[2])) return undefined;
  const [, what, n] = m;
  const at = (k: number) => k >= 60 ? "11:00" : `10:${String(k).padStart(2, "0")}`;
  const off = at(Math.max(1, Math.floor(Number(n) / 2)));
  return { axis: "경계값", note: `${what} ${n}분 단위`, ask: `한 건이 ${n}분보다 오래 걸리면 뒤 시간을 함께 막는지에 따라`, points: [
    { label: "고를 수 있는 시각", value: `10:00과 그다음 시각 ${at(Number(n))}`, applies: true, expected: "둘 다 고를 수 있다" },
    { label: "사이 시각", value: `${off}`, applies: false, expected: "고를 수 없다" },
    { label: "요청을 고쳐 보냄", value: `${off}으로 바꾼 예약 요청`, applies: false, expected: "예약되지 않는다" },
    { label: "바로 뒤 시각", value: `10:00이 찬 뒤 ${at(Number(n))} 예약`, applies: true, expected: "예약된다" },
  ] };
}

/** "차량 번호를 입력하면 지난 정비 기록을 불러온다" */
function loadPast(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+ ?번호)[을를] (?:입력하|넣으)면 (?:지난|이전|예전) ([가-힣 ]{1,10}?)[을를] (?:불러온다|보여 준다|가져온다)/);
  if (!m) return undefined;
  const [, num, what] = m;
  return { axis: "정상", note: `${josa(num, "으로", "로")} 지난 ${what} 불러오기`, ask: `본인 것이 아닌 ${josa(num, "을", "를")} 입력하면`, points: [
    { label: "기록이 있음", value: `${josa(what, "이", "가")} 있는 ${num}`, applies: true, expected: `지난 ${josa(what, "이", "가")} 보인다` },
    { label: "기록이 없음", value: `${josa(what, "이", "가")} 없는 ${num}`, applies: false, expected: `${josa(what, "이", "가")} 없다는 것을 알 수 있다. 다른 기록이 보이지 않는다` },
    { label: "빈칸을 넣음", value: `가운데나 끝에 빈칸을 넣은 ${num}`, applies: true, expected: `빈칸 없이 넣었을 때와 같은 ${josa(what, "이", "가")} 보인다` },
    { label: "남의 번호", value: `다른 사람의 ${num}`, applies: false, open: true, expected: `남의 ${josa(what, "이", "가")} 보이는지 기록해 PM에게 확인한다` },
  ] };
}

/** "견적 금액은 부품값과 공임을 더한 금액이다" */
function sumOfTwo(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] ([가-힣]+)[과와] ([가-힣]+)[을를] 더한 (?:금액|값|가격)이다/);
  if (!m) return undefined;
  const [, total, a, b] = m;
  return { axis: "정상", note: `${total} = ${a} + ${b}`, ask: `${total}에 부가세가 들어 있는지에 따라`, points: [
    { label: "둘 다 있음", value: `${a} 35,000원, ${b} 20,000원`, applies: true, expected: `${josa(total, "이", "가")} 55,000원이다` },
    { label: `${a} 0원`, value: `${a} 0원, ${b} 20,000원`, applies: true, expected: `${josa(total, "이", "가")} 20,000원이다` },
    { label: "여러 개", value: `${a} 35,000원짜리 2개, ${b} 20,000원`, applies: true, expected: `${josa(total, "이", "가")} 90,000원이다` },
    { label: "하나를 뺌", value: `${a} 35,000원짜리 2개에서 1개를 뺌, ${b} 20,000원`, applies: true, expected: `${josa(total, "이", "가")} 55,000원으로 바뀐다` },
  ] };
}

/** "동의하지 않으면 정비를 시작하지 않는다" */
function needConsent(text: string): Situations | undefined {
  const m = text.match(/^(?:[가-힣]+[이가] )?(동의|승인)하지 않으면 ([가-힣]+)[을를] (시작|진행)하지 않는다/);
  if (!m) return undefined;
  const [, ok, what, act] = m;
  return { axis: "정상", note: `${ok} 없이 ${what} ${act} 안 함`, ask: `${josa(ok, "을", "를")} 묻고 답이 없으면 얼마나 기다리는지에 따라`, points: [
    { label: ok, value: `${ok}함`, applies: true, expected: `${josa(what, "을", "를")} ${act}할 수 있다` },
    { label: `${ok}하지 않음`, value: `${ok}하지 않음을 누름`, applies: false, expected: `${josa(what, "을", "를")} ${act}할 수 없다` },
    { label: "답이 없음", value: `${josa(ok, "을", "를")} 물었지만 아직 답이 없음`, applies: false, expected: `${josa(what, "을", "를")} ${act}할 수 없다` },
    { label: "마음을 바꿈", value: `${ok}하지 않았다가 다시 ${ok}함`, applies: true, open: true, expected: `${josa(what, "을", "를")} ${act}할 수 있는지 기록해 PM에게 확인한다` },
  ] };
}

/** "부품이 없으면 도착 예정일을 알려 준다", "부품이 없으면 들어오는 날을 알려 준다" */
function arrivalDay(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] (?:없|떨어지|모자라)으?면 (?:(도착|입고) 예정일|(?:들어오|도착하)는 날)을 (?:알려 준다|보여 준다|안내한다)/);
  if (!m) return undefined;
  const [, what, act = "도착"] = m;
  return { axis: "정상", note: `${josa(what, "이", "가")} 없으면 ${act} 예정일`, ask: `${act} 예정일이 늦어지면`, points: [
    { label: `${what} 없음`, value: `${josa(what, "이", "가")} 하나도 없음`, applies: true, expected: `${act} 예정일이 날짜로 보인다` },
    { label: `${what} 있음`, value: `${josa(what, "이", "가")} 있음`, applies: false, expected: `${act} 예정일이 보이지 않는다` },
    { label: "일부만 있음", value: `${what} 2개가 필요한데 1개만 있음`, applies: true, expected: `${act} 예정일이 보인다` },
    { label: "날짜를 모름", value: `${act}할 날을 아직 모르는 ${what}`, applies: true, open: true, expected: "빈칸이나 지난 날짜로 보이지 않는지 기록해 PM에게 확인한다" },
  ] };
}

/** "엔진오일은 10,000km 또는 1년마다 교체 알림을 보낸다" */
function eitherEvery(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] ([\d,]+)(km|회|시간) (?:또는|이나|나) (\d+)(년|개월)마다 ([가-힣 ]*알림)[을를] 보낸다/i);
  if (!m) return undefined;
  const [, what, far, unit, n, term, alarm] = m;
  const num = Number(far.replace(/,/g, ""));
  const near = (num - 1).toLocaleString("en-US");
  const months = Number(n) * (term === "년" ? 12 : 1);
  return { axis: "경계값", note: `${josa(what, "은", "는")} ${far}${unit}, ${n}${term} 가운데 먼저 온 쪽`, ask: `${far}${unit}, ${n}${term} 가운데 먼저 온 쪽에서 한 번만 보내는지에 따라`, points: [
    { label: `${far}${unit}를 먼저 채움`, value: `마지막 교체 뒤 ${far}${unit}, 1개월`, applies: true, expected: `${josa(alarm, "이", "가")} 온다` },
    { label: `${n}${term}이 먼저 지남`, value: `마지막 교체 뒤 100${unit}, ${n}${term}`, applies: true, expected: `${josa(alarm, "이", "가")} 온다` },
    { label: "둘 다 모자람", value: `마지막 교체 뒤 ${near}${unit}, ${months - 1}개월`, applies: false, expected: `${josa(alarm, "이", "가")} 오지 않는다` },
    { label: "같은 날 둘 다 됨", value: `마지막 교체 뒤 ${far}${unit}인 날이 꼭 ${n}${term}째`, applies: true, expected: `${josa(alarm, "이", "가")} 두 번 오지 않는다` },
    { label: "새로 교체함", value: `${josa(alarm, "을", "를")} 받고 교체를 마침`, applies: false, expected: `그날부터 다시 세고, 바로 ${josa(alarm, "이", "가")} 오지 않는다` },
  ] };
}

/** "교체한 부품은 6개월 또는 10,000km까지 무상으로 보증한다" */
function eitherUntil(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (\d+)(년|개월) (?:또는|이나|나) ([\d,]+)(km|회|시간)까지 (?:무상|무료)(?:으로|로)? ?(보증|수리|교환)/i);
  if (!m) return undefined;
  const [, what, n, term, far, unit, act] = m;
  const num = Number(far.replace(/,/g, ""));
  const s = (x: number) => x.toLocaleString("en-US");
  return { axis: "경계값", note: `${n}${term}, ${far}${unit}까지 무상 ${act}`, ask: `${n}${term}, ${far}${unit} 가운데 하나만 지나도 무상 ${josa(act, "이", "가")} 끝나는지에 따라`, points: [
    { label: "둘 다 안", value: `교체한 지 ${n}${term}이 되기 하루 전, ${s(num - 1)}${unit}`, applies: true, expected: `무상으로 ${act}된다` },
    { label: `${unit}만 지남`, value: `교체한 지 1개월, ${s(num + 1)}${unit}`, applies: true, open: true, expected: `무상인지 유상인지 기록해 PM에게 확인한다` },
    { label: "기간만 지남", value: `교체한 지 ${n}${term}에서 하루 지남, 100${unit}`, applies: true, open: true, expected: `무상인지 유상인지 기록해 PM에게 확인한다` },
    { label: "둘 다 지남", value: `교체한 지 ${n}${term}에서 하루 지남, ${s(num + 1)}${unit}`, applies: false, expected: `무상으로 ${act}되지 않는다` },
  ] };
}

/** "차를 3일 넘게 찾아가지 않으면 하루 1만원의 보관료를 받는다" */
function keepingFee(text: string): Situations | undefined {
  const m = text.match(/(\d+)일 넘게 (찾아가지|가져가지|반납하지) 않으면 하루(?:에)? ([\d,]+만?)\s?원(?:의|씩)? ([가-힣]+료)[을를] (?:받는다|낸다|부과한다)/);
  if (!m) return undefined;
  const [, n, , won, fee] = m;
  const one = won.endsWith("만") ? Number(won.slice(0, -1).replace(/,/g, "")) * 10000 : Number(won.replace(/,/g, ""));
  const s = (x: number) => x.toLocaleString("en-US");
  const day = Number(n);
  return { axis: "경계값", note: `${day}일 넘으면 하루 ${s(one)}원`, ask: `${josa(fee, "을", "를")} ${day + 1}일째부터 세는지, 지난 ${day}일까지 더해 세는지에 따라`, points: [
    { label: `${day}일째`, value: `${day}일째에 찾아감`, applies: false, expected: `${josa(fee, "이", "가")} 0원이다` },
    { label: `${day + 1}일째`, value: `${day + 1}일째에 찾아감`, applies: true, expected: `${josa(fee, "이", "가")} 붙는다. ${day + 1}일째부터 세면 ${s(one)}원이다` },
    { label: `${day + 3}일째`, value: `${day + 3}일째에 찾아감`, applies: true, expected: `${day + 1}일째부터 세면 ${josa(fee, "이", "가")} ${s(one * 3)}원이다` },
    { label: "맡긴 쪽 사정이 아님", value: `일이 늦게 끝나 ${day}일을 넘김`, applies: true, open: true, expected: `${josa(fee, "이", "가")} 붙는지 기록해 PM에게 확인한다` },
  ] };
}

/** "4명 이상: 평일 1인당 19,000원 / 주말 1인당 22,000원" */
function perHeadRow(text: string): Situations | undefined {
  const m = text.match(/^(\d+)명 이상: 평일 (?:1인당|한 명에) ([\d,]+)원 \/ 주말 (?:1인당|한 명에) ([\d,]+)원/);
  if (!m) return undefined;
  const n = Number(m[1]);
  const [day, end] = [m[2], m[3]].map((x) => Number(x.replace(/,/g, "")));
  const s = (x: number) => x.toLocaleString("en-US");
  return { axis: "경계값", note: `${n}명부터 1인당 요금`, points: [
    { label: `평일 ${n}명`, value: `평일, ${n}명`, applies: true, expected: `요금이 ${s(day * n)}원이다` },
    { label: `주말 ${n}명`, value: `주말, ${n}명`, applies: true, expected: `요금이 ${s(end * n)}원이다` },
    { label: `평일 ${n + 1}명`, value: `평일, ${n + 1}명`, applies: true, expected: `요금이 ${s(day * (n + 1))}원이다` },
    { label: `${n - 1}명`, value: `평일, ${n - 1}명`, applies: false, expected: `1인당 ${s(day)}원으로 계산하지 않는다` },
    { label: "인원을 바꿈", value: `${n}명으로 예약한 뒤 ${n + 1}명으로 바꿈`, applies: true, open: true, expected: "늘어난 만큼 다시 계산하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "시작 10분 전까지 오지 않으면 자동으로 취소된다" */
function noShowBefore(text: string): Situations | undefined {
  const m = text.match(/^(?:예약 |이용 )?(시작|입장) (\d+)분 전까지 (?:오지|도착하지|체크인하지) 않으면 (?:예약이 )?(?:자동으로 |자동 )?취소(?:된다|한다)/);
  if (!m || Number(m[2]) < 2) return undefined;
  const [, base, n] = m;
  return { axis: "경계값", note: `${base} ${n}분 전까지 오지 않으면 취소`, ask: `오지 않아 취소되면 낸 돈을 돌려주는지에 따라`, points: [
    { label: "일찍 옴", value: `${base} ${Number(n) + 1}분 전에 도착`, applies: false, expected: "취소되지 않는다" },
    { label: `꼭 ${n}분 전`, value: `${base} 꼭 ${n}분 전에 도착`, applies: false, expected: "취소되지 않는다" },
    { label: "늦게 옴", value: `${base} ${Number(n) - 1}분 전에 도착`, applies: true, expected: "이미 취소되어 있다" },
    { label: "일부만 옴", value: `${n}분 전까지 일행 가운데 한 명만 도착`, applies: true, open: true, expected: "취소되는지 기록해 PM에게 확인한다" },
  ] };
}

/** "예약금은 한 팀에 2만원이다" */
function perTeam(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+금|[가-힣]+비)[은는] (?:한 팀|팀)(?:에|당) ([\d,]+만?)\s?원(?:이다|을 (?:낸다|받는다))/);
  if (!m) return undefined;
  const [, fee] = m;
  const won = (m[2].endsWith("만") ? Number(m[2].slice(0, -1).replace(/,/g, "")) * 10000 : Number(m[2].replace(/,/g, ""))).toLocaleString("en-US");
  return { axis: "정상", note: `한 팀에 ${won}원`, ask: `낸 ${josa(fee, "을", "를")} 이용 요금에서 빼는지에 따라`, points: [
    { label: "적은 팀", value: "2명인 팀", applies: true, expected: `${josa(fee, "이", "가")} ${won}원이다` },
    { label: "많은 팀", value: "6명인 팀", applies: true, expected: `${josa(fee, "이", "가")} ${won}원이다. 사람 수를 곱하지 않는다` },
    { label: "인원을 바꿈", value: "예약한 뒤 2명에서 4명으로 바꿈", applies: true, expected: `${josa(fee, "이", "가")} 그대로 ${won}원이다` },
    { label: "두 번 예약", value: "같은 사람이 두 시간대를 예약", applies: true, open: true, expected: `예약마다 ${won}원씩 내는지 기록해 PM에게 확인한다` },
  ] };
}

/** "당일 취소는 예약금을 돌려주지 않는다" */
function noRefundToday(text: string): Situations | undefined {
  const m = text.match(/^당일(?:에)? 취소(?:하면|는|한 경우) ([가-힣]+)[을를] (?:돌려주지|환불하지) 않는다/);
  if (!m) return undefined;
  const [, money] = m;
  return { axis: "경계값", note: `당일 취소는 ${money} 안 돌려줌`, ask: "가게 사정으로 당일에 취소하면", points: [
    { label: "날이 바뀐 직후", value: "이용하는 날 00:00에 취소", applies: true, expected: `취소되고 ${josa(money, "을", "를")} 돌려받지 못한다` },
    { label: "당일에 예약하고 취소", value: "오늘 이용할 것을 오늘 예약하고 바로 취소", applies: true, open: true, expected: `${josa(money, "을", "를")} 돌려받지 못하는지 기록해 PM에게 확인한다` },
    { label: "취소하기 전", value: "당일에 취소를 누름", applies: true, open: true, expected: `취소를 마치기 전에 ${josa(money, "을", "를")} 돌려받지 못한다는 것을 알 수 있는지 기록해 PM에게 확인한다` },
  ] };
}

/** "힌트는 한 팀에 3번까지 쓸 수 있다" */
function perTeamTimes(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (?:한 팀|팀)(?:에|당) (\d+)(번|회|개)까지 (?:만 )?(?:쓸|받을|사용할|볼) 수 있다/);
  if (!m) return undefined;
  const [, what, n, unit] = m;
  const k = Number(n);
  return { axis: "경계값", note: `${what} 한 팀에 ${n}${unit}`, ask: `${josa(what, "을", "를")} 다 쓴 뒤 더 쓰려고 하면`, points: [
    { label: "마지막", value: `${k}${unit}째 ${what}`, applies: true, expected: "쓸 수 있다" },
    { label: "하나 더", value: `${k + 1}${unit}째 ${what}`, applies: false, expected: "쓸 수 없다" },
    { label: "팀원이 나눠 씀", value: `한 팀의 두 사람이 각자 휴대폰으로 ${josa(what, "을", "를")} 씀`, applies: true, expected: `두 사람이 쓴 것을 합쳐 ${k}${unit}까지다` },
    { label: "같은 것을 다시 봄", value: `이미 본 ${josa(what, "을", "를")} 다시 엶`, applies: true, open: true, expected: `또 한 번으로 세는지 기록해 PM에게 확인한다` },
    { label: "다음 이용", value: `${k}${unit} 다 쓴 팀의 다음 예약`, applies: true, expected: `다시 ${k}${unit}까지 쓸 수 있다` },
  ] };
}

/** "보호자가 함께 오면 만 12세부터 가능하다" */
function agedWith(text: string): Situations | undefined {
  const m = text.match(/^(보호자|부모|어른|성인)[이가]? (?:함께|같이|동반) ?(?:오면|하면|있으면) (?:만 )?(\d+)세(?:부터|도|\s이상이면) (?:가능하다|할 수 있다|이용할 수 있다|예약할 수 있다)/);
  if (!m) return undefined;
  const [, who, n] = m;
  return { axis: "경계값", note: `${josa(who, "과", "와")} 함께면 만 ${n}세부터`, ask: `${josa(who, "으로", "로")} 보는 사람이 부모뿐인지, 다른 어른도 되는지에 따라`, points: [
    { label: "생일 당일", value: `오늘 만 ${n}세가 된 사람, ${josa(who, "과", "와")} 함께`, applies: true, expected: "가능하다" },
    { label: "하루 모자람", value: `내일 만 ${n}세가 되는 사람, ${josa(who, "과", "와")} 함께`, applies: false, expected: "가능하지 않다" },
    { label: "혼자 옴", value: `만 ${n}세, ${who} 없음`, applies: false, expected: "가능하지 않다" },
  ] };
}

/** "성공하면 기록이 순위표에 올라간다" */
function onBoard(text: string): Situations | undefined {
  const m = text.match(/^(성공|완주|통과|우승)하면 ([가-힣]+)[이가] (순위표|랭킹|리더보드)에 (?:올라간다|오른다|등록된다|표시된다)/);
  if (!m) return undefined;
  const [, win, what, board] = m;
  return { axis: "정상", note: `${win}한 ${josa(what, "은", "는")} ${board}에`, ask: `${board}에 이름이 어떻게 나오고 빼 달라고 할 수 있는지에 따라`, points: [
    { label: win, value: `${josa(what, "을", "를")} 남기고 ${win}`, applies: true, expected: `${board}에 올라간다` },
    { label: `${win}하지 못함`, value: `${win}하지 못하고 끝남`, applies: false, expected: `${board}에 올라가지 않는다` },
    { label: `같은 ${what}`, value: `먼저 오른 것과 ${josa(what, "이", "가")} 같음`, applies: true, open: true, expected: "순위를 어떻게 매기는지 기록해 PM에게 확인한다" },
    { label: "더 나쁜 기록", value: `다시 도전해 전보다 나쁜 ${josa(what, "으로", "로")} ${win}`, applies: true, open: true, expected: "둘 다 남는지, 좋은 쪽만 남는지 기록해 PM에게 확인한다" },
  ] };
}

/** "한 상품을 100개 넘게 발주하면 한 번 더 확인한다" */
function askTwice(text: string): Situations | undefined {
  const m = text.match(/^(.*?)(\d[\d,]*)(개|상자|장|건|명) (넘게|이상) ([가-힣]+)하면 (?:한 번 더|다시 한 번|다시) (?:확인한다|묻는다|물어본다)/);
  if (!m) return undefined;
  const [, , num, unit, how, act] = m;
  const n = Number(num.replace(/,/g, "")), first = how === "넘게" ? n + 1 : n;
  return { axis: "경계값", note: `${first}${unit}부터 한 번 더 물음`, ask: `여러 번 나누어 합계가 ${num}${josa(unit, "을", "를")} 넘으면`, points: [
    { label: `${first - 1}${unit}`, value: `${first - 1}${unit} ${act}`, applies: false, expected: `묻지 않고 ${act}된다` },
    { label: `${first}${unit}`, value: `${first}${unit} ${act}`, applies: true, expected: `${act}되기 전에 다시 묻는다` },
    { label: "그만둠", value: `${first}${unit} ${act}에서 물었을 때 취소를 누름`, applies: true, expected: `${act}되지 않는다` },
    { label: "나누어 함", value: `${n}${unit} ${act}한 뒤 같은 것을 1${unit} 더 ${act}`, applies: true, open: true, expected: "다시 묻는지 기록해 PM에게 확인한다" },
  ] };
}

/** "발주 수량은 상자 단위로만 입력할 수 있다" */
function boxUnit(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]*수량)[은는] (상자|박스|묶음|세트) 단위로만 (입력|주문|발주)할 수 있다/);
  if (!m) return undefined;
  const [, what, box, act] = m;
  return { axis: "경계값", note: `${what} ${box} 단위`, ask: `${josa(what, "이", "가")} ${box} 수로 보이는지 낱개 수로 보이는지에 따라`, points: [
    { label: `1${box}`, value: `한 ${box}에 12개인 상품 1${box}`, applies: true, expected: `${act}되고, 낱개로는 12개로 센다` },
    { label: "낱개", value: `한 ${box}에 12개인 상품 5개`, applies: false, expected: `${act}되지 않는다` },
    { label: `반 ${box}`, value: `1.5${box}`, applies: false, expected: `${act}되지 않는다` },
    { label: "0", value: `0${box}`, applies: false, expected: `${act}되지 않는다` },
  ] };
}

/** "어제 판 수량을 바탕으로 추천 수량을 보여 준다" */
function fromYesterday(text: string): Situations | undefined {
  const m = text.match(/^(어제|지난주|지난달) (?:판|팔린) (?:수량|양)[을를] (?:바탕|기준)으로 (추천 [가-힣]+|[가-힣]+ 추천)[을를] (?:보여 준다|알려 준다|표시한다)/);
  if (!m) return undefined;
  const [, when, what] = m;
  return { axis: "정상", note: `${when} 판 수량으로 ${what}`, ask: `${josa(what, "을", "를")} 어떻게 계산하는지에 따라`, points: [
    { label: "팔린 상품", value: `${when} 12개 팔린 상품`, applies: true, expected: `${josa(what, "이", "가")} 보인다` },
    { label: "팔리지 않은 상품", value: `${when} 하나도 팔리지 않은 상품`, applies: true, open: true, expected: `${josa(what, "이", "가")} 0인지 보이지 않는지 기록해 PM에게 확인한다` },
    { label: "새 상품", value: `오늘 등록해 판 기록이 없는 상품`, applies: true, open: true, expected: `${josa(what, "이", "가")} 어떻게 나오는지 기록해 PM에게 확인한다` },
    { label: "환불이 있음", value: `${when} 12개 팔리고 2개가 환불된 상품`, applies: true, open: true, expected: "12개로 세는지 10개로 세는지 기록해 PM에게 확인한다" },
  ] };
}

/** "바코드를 찍으면 상품과 남은 수량이 보인다" */
function scanItem(text: string): Situations | undefined {
  const m = text.match(/^(바코드|QR ?코드)[을를] (?:찍으|스캔하|읽으)면 ([가-힣]+)[과와] ((?:남은 |현재 )?(?:수량|재고))[이가] (?:보인다|나온다|표시된다)/i);
  if (!m) return undefined;
  const [, code, what, left] = m;
  return { axis: "정상", note: `${josa(code, "을", "를")} 찍으면 ${josa(what, "과", "와")} ${left}`, ask: `${josa(code, "이", "가")} 찢어지거나 흐려 읽히지 않으면`, points: [
    { label: "한 번 찍음", value: `등록된 ${josa(code, "을", "를")} 한 번 찍음`, applies: true, expected: `그 ${josa(what, "과", "와")} ${josa(left, "이", "가")} 보인다` },
    { label: "방금 팔림", value: `${josa(what, "을", "를")} 하나 판 직후 찍음`, applies: true, expected: `${josa(left, "이", "가")} 하나 줄어 보인다` },
    { label: "빠르게 두 번", value: `같은 ${josa(code, "을", "를")} 1초 안에 두 번 찍음`, applies: true, expected: `${josa(what, "이", "가")} 한 번만 보이고 수량이 바뀌지 않는다` },
    { label: "다른 것을 이어 찍음", value: `다른 ${what}의 ${josa(code, "을", "를")} 이어서 찍음`, applies: true, expected: `나중에 찍은 ${josa(what, "이", "가")} 보인다` },
  ] };
}

/** "입고 수량이 발주 수량과 다르면 차이를 빨간색으로 표시한다" */
function diffRed(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+ ?수량)[이가] ([가-힣]+ ?수량)[과와] 다르면 차이를 (빨간색|노란색|주황색)(?:으로)? (?:표시한다|보여 준다)/);
  if (!m) return undefined;
  const [, a, b, color] = m;
  return { axis: "정상", note: `${josa(a, "이", "가")} ${josa(b, "과", "와")} 다르면 ${color}`, ask: `색을 구별하기 어려운 사람에게 차이를 어떻게 알리는지에 따라`, points: [
    { label: "같음", value: `${b} 10개, ${a} 10개`, applies: false, expected: `${josa(color, "이", "가")} 보이지 않는다` },
    { label: "모자람", value: `${b} 10개, ${a} 8개`, applies: true, expected: `2개 모자란다는 것이 ${color}으로 보인다` },
    { label: "남음", value: `${b} 10개, ${a} 12개`, applies: true, expected: `2개 많다는 것이 ${color}으로 보인다` },
    { label: "하나도 없음", value: `${b} 10개, ${a} 0개`, applies: true, expected: `10개 모자란다는 것이 ${color}으로 보인다` },
    { label: "고쳐서 맞춤", value: `${a} 8개를 10개로 고침`, applies: false, expected: `${josa(color, "이", "가")} 사라진다` },
  ] };
}

/** "등록되지 않은 바코드는 새 상품으로 등록할 수 있다" */
function newCode(text: string): Situations | undefined {
  const m = text.match(/^등록되지 않은 ([가-힣A-Za-z ]+?)[은는] 새 ([가-힣]+?)(?:으로|로) 등록할 수 있다/);
  if (!m) return undefined;
  const [, code, what] = m;
  return { axis: "정상", note: `등록되지 않은 ${code} 등록`, ask: `새 ${josa(what, "을", "를")} 등록할 수 있는 사람이 누구인지에 따라`, points: [
    { label: "처음 보는 것", value: `등록되지 않은 ${code}`, applies: true, expected: `새 ${josa(what, "으로", "로")} 등록할 수 있다` },
    { label: "이미 있는 것", value: `이미 등록된 ${code}`, applies: false, expected: `새로 등록되지 않고 있던 ${josa(what, "이", "가")} 보인다` },
    { label: "동시에 등록", value: `두 기기에서 같은 ${josa(code, "을", "를")} 동시에 등록`, applies: true, expected: `${josa(what, "이", "가")} 하나만 생긴다` },
    { label: "하다가 그만둠", value: `등록하다가 닫고 같은 ${josa(code, "을", "를")} 다시 찍음`, applies: true, expected: `여전히 새 ${josa(what, "으로", "로")} 등록할 수 있다` },
  ] };
}

/** "유통기한이 지난 상품은 계산대에서 팔 수 없다" */
function expiredSale(text: string): Situations | undefined {
  const m = text.match(/^(유통기한|소비기한|유효기간)[이가] 지난 ([가-힣]+)[은는] (?:([가-힣]+)에서 )?(?:팔|판매할|쓸|사용할) 수 없다/);
  if (!m) return undefined;
  const [, term, what] = m;
  const act = /팔|판매/.test(text) ? "팔" : "쓸";
  return { axis: "경계값", note: `${josa(term, "이", "가")} 지난 ${what}`, ask: `찍은 뒤 계산을 마치기 전에 ${josa(term, "이", "가")} 지나면`, points: [
    { label: "아직 남음", value: `${josa(term, "이", "가")} 1분 남은 ${what}`, applies: false, expected: `${act} 수 있다` },
    { label: "방금 지남", value: `${josa(term, "이", "가")} 1분 지난 ${what}`, applies: true, expected: `${act} 수 없다` },
    { label: "섞여 있음", value: `${josa(term, "이", "가")} 지난 것과 남은 것을 함께 담음`, applies: true, expected: `지난 것만 ${act} 수 없고, 어느 것인지 알 수 있다` },
    { label: "직접 번호를 넣음", value: `${josa(term, "이", "가")} 지난 ${what}의 번호를 손으로 입력`, applies: true, expected: `${act} 수 없다` },
  ] };
}

/** "유통기한이 2시간 남은 도시락은 30% 할인한다" */
function leftOff(text: string): Situations | undefined {
  const m = text.match(/^(유통기한|소비기한|마감)[이가] (\d+)(시간|일) 남은 ([가-힣]+)[은는] (\d+)% (?:할인한다|할인된다|싸게 판다)/);
  if (!m) return undefined;
  const [, term, n, unit, what, off] = m;
  const now = (5000 * (100 - Number(off)) / 100).toLocaleString("en-US");
  const small = unit === "시간" ? "분" : "시간";
  return { axis: "경계값", note: `${term} ${n}${unit} 전부터 ${off}% 할인`, ask: `${n}${unit} 안으로 남은 것도 모두 할인하는지, 더 많이 깎는지에 따라`, points: [
    { label: `꼭 ${n}${unit} 남음`, value: `${josa(term, "이", "가")} 꼭 ${n}${unit} 남은 5,000원짜리 ${what}`, applies: true, expected: `${now}원이다` },
    { label: `${n}${unit}보다 많이 남음`, value: `${josa(term, "이", "가")} ${n}${unit} 1${small} 남은 5,000원짜리 ${what}`, applies: false, expected: "5,000원이다" },
    { label: `${n}${unit}보다 적게 남음`, value: `${josa(term, "이", "가")} ${n}${unit}에서 1${small} 모자라게 남은 5,000원짜리 ${what}`, applies: true, open: true, expected: `${now}원인지 기록해 PM에게 확인한다` },
    { label: `${what} 아님`, value: `${josa(term, "이", "가")} ${n}${unit} 남은 다른 상품`, applies: false, expected: "할인되지 않는다" },
  ] };
}

/** "폐기한 상품은 이유를 골라야 저장된다" */
function mustPick(text: string): Situations | undefined {
  const m = text.match(/^(?:([가-힣]+)한 )?([가-힣]+)[은는] (이유|사유|까닭)[을를] (골라|선택해|입력해|적어)야 (저장|등록|처리)(?:된다|할 수 있다)/);
  if (!m) return undefined;
  const [, did = "처리", what, why, , act] = m;
  return { axis: "정상", note: `${josa(why, "이", "가")} 있어야 ${act}`, ask: `${josa(why, "으로", "로")} 고를 수 있는 것이 무엇인지에 따라`, points: [
    { label: `${why} 있음`, value: `${did}한 ${what}에 ${josa(why, "을", "를")} 넣음`, applies: true, expected: `${act}된다` },
    { label: `${why} 없음`, value: `${josa(why, "을", "를")} 비워 둠`, applies: false, expected: `${act}되지 않는다` },
    { label: "나중에 고침", value: `${act}한 뒤 ${josa(why, "을", "를")} 지움`, applies: false, expected: `지운 채로 ${act}되지 않는다` },
    { label: "여러 개를 한꺼번에", value: `${what} 3개를 한꺼번에 ${did}하면서 하나만 ${josa(why, "을", "를")} 비움`, applies: false, open: true, expected: `어느 것이 비었는지 알 수 있는지 기록해 PM에게 확인한다` },
  ] };
}

/** "재고는 0보다 작아질 수 없다" */
function notBelowZero(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] 0(?:개|원|점)?보다 (?:작아질|적어질|내려갈) 수 없다/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "경계값", note: `${what} 0 아래로 안 감`, ask: `${josa(what, "이", "가")} 0인데 실물이 남아 있으면`, points: [
    { label: "0이 됨", value: `${josa(what, "이", "가")} 1일 때 1을 뺌`, applies: true, expected: `${josa(what, "이", "가")} 0이 된다` },
    { label: "0에서 뺌", value: `${josa(what, "이", "가")} 0일 때 1을 뺌`, applies: false, expected: `${josa(what, "이", "가")} 0 그대로다` },
    { label: "많이 뺌", value: `${josa(what, "이", "가")} 3일 때 5를 뺌`, applies: false, expected: `${josa(what, "이", "가")} -2가 되지 않는다` },
    { label: "두 곳에서 동시에", value: `${josa(what, "이", "가")} 1일 때 두 기기에서 동시에 1을 뺌`, applies: false, expected: `한 번만 빠지고 ${josa(what, "이", "가")} 0이다` },
    { label: "직접 적음", value: `${what} 칸에 -1을 입력`, applies: false, expected: "저장되지 않는다" },
  ] };
}

/** "재고를 고치면 누가 언제 고쳤는지 남긴다" */
function whoWhenLog(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[을를] (고치|바꾸|수정하|변경하)면 누가 언제 (?:고쳤|바꿨|바꾸었|수정했|변경했)는지 (?:남긴다|기록한다|보여 준다)/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "정상", note: `${what} 고친 기록`, ask: `고친 기록에 고치기 전 값도 남기는지에 따라`, points: [
    { label: "한 번 고침", value: `${josa(what, "을", "를")} 10에서 7로 고침`, applies: true, expected: "고친 사람과 날짜, 시각이 남는다" },
    { label: "잇달아 고침", value: `두 사람이 1분 사이에 ${josa(what, "을", "를")} 고침`, applies: true, expected: "두 번 모두 고친 순서대로 남는다" },
    { label: "같은 값", value: `${josa(what, "을", "를")} 바꾸지 않고 저장`, applies: true, open: true, expected: "기록이 남는지 기록해 PM에게 확인한다" },
    { label: "기록을 지움", value: "고친 사람이 자기 기록을 지우려고 함", applies: false, open: true, expected: "지울 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "공과금은 사는 사람 수로 똑같이 나눈다" */
function splitEven(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (?:사는 |함께 사는 |모인 |참여한 )?(?:사람|인원) ?수(?:로|만큼|대로) (?:똑같이 |같게 )?(?:나눈다|나누어 낸다|나눠 낸다)/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "경계값", note: `${josa(what, "을", "를")} 사람 수로 나눔`, ask: "나누어떨어지지 않을 때 남는 돈을 누가 내는지에 따라", points: [
    { label: "나누어떨어짐", value: `${what} 90,000원, 3명`, applies: true, expected: "한 사람에 30,000원이다" },
    { label: "나누어떨어지지 않음", value: `${what} 100,000원, 3명`, applies: true, expected: `세 사람 몫을 더하면 100,000원이다` },
    { label: "혼자", value: `${what} 90,000원, 1명`, applies: true, expected: "90,000원이다" },
    { label: "사람이 바뀜", value: `3명이 나눈 뒤 한 명이 나감`, applies: true, open: true, expected: "이미 나눈 돈이 바뀌는지 기록해 PM에게 확인한다" },
  ] };
}

/** "달 중간에 들어온 사람은 산 날만큼만 낸다" */
function daysLived(text: string): Situations | undefined {
  const m = text.match(/^(?:달|월) (?:중간|도중)에 (들어온|가입한|시작한) 사람은 (산|쓴|이용한) 날(?:만큼|수만큼|수대로)만? 낸다/);
  if (!m) return undefined;
  const [, came, used] = m;
  return { axis: "경계값", note: `${used} 날만큼만 냄`, ask: `${came} 날도 하루로 세는지에 따라`, points: [
    { label: "한가운데", value: `한 사람 몫이 30,000원인 30일짜리 달, 16일에 ${came} 사람`, applies: true, expected: "15일 치인 15,000원이다" },
    { label: "첫날", value: `한 사람 몫이 30,000원인 30일짜리 달, 1일에 ${came} 사람`, applies: true, expected: "30,000원이다" },
    { label: "마지막 날", value: `한 사람 몫이 30,000원인 30일짜리 달, 30일에 ${came} 사람`, applies: true, expected: "하루 치인 1,000원이다" },
    { label: "중간에 나감", value: `한 사람 몫이 30,000원인 30일짜리 달, 15일에 나간 사람`, applies: true, open: true, expected: "날수로 나누는지 기록해 PM에게 확인한다" },
  ] };
}

/** "공과금은 매달 25일까지 내야 한다" */
function dueDay(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] 매달 (\d+)일까지 내야 한다/);
  if (!m || Number(m[2]) > 28) return undefined;
  const [, what, d] = m;
  return { axis: "경계값", note: `${what} 매달 ${d}일까지`, ask: `${d}일이 휴일이면 다음 날까지 받는지에 따라`, points: [
    { label: "마지막 순간", value: `${d}일 23:59에 냄`, applies: true, expected: "늦지 않은 것으로 나온다" },
    { label: "하루 늦음", value: `${Number(d) + 1}일 00:00에 냄`, applies: false, expected: "늦은 것으로 나온다" },
    { label: "일부만 냄", value: `${d}일까지 절반만 냄`, applies: false, expected: "다 낸 것으로 나오지 않는다" },
    { label: "두 번 냄", value: `이미 낸 달의 ${josa(what, "을", "를")} 다시 내려고 함`, applies: false, open: true, expected: "또 낼 수 없는지 기록해 PM에게 확인한다" },
  ] };
}

/** "기한이 지나면 하루에 500원씩 연체료가 붙는다" */
function lateFeeADay(text: string): Situations | undefined {
  const m = text.match(/^(?:기한|납부일|반납일|마감일?)[이가] 지나면 하루에? ([\d,]+)원씩 (연체료|수수료|벌금)[이가를을]? (?:붙는다|생긴다|낸다|받는다)/);
  if (!m) return undefined;
  const fee = m[2];
  const won = Number(m[1].replace(/,/g, ""));
  const s = (k: number) => (won * k).toLocaleString("en-US");
  return { axis: "경계값", note: `하루에 ${s(1)}원씩 ${fee}`, ask: `${josa(fee, "이", "가")} 끝없이 쌓이는지, 가장 많이 붙는 금액이 있는지에 따라`, points: [
    { label: "기한 날", value: "기한인 날 23:59", applies: false, expected: `${josa(fee, "이", "가")} 0원이다` },
    { label: "하루 지남", value: "기한 다음 날", applies: true, expected: `${josa(fee, "이", "가")} ${s(1)}원이다` },
    { label: "열흘 지남", value: "기한에서 10일 지남", applies: true, expected: `${josa(fee, "이", "가")} ${s(10)}원이다` },
    { label: "낸 뒤", value: "기한에서 3일 지나 모두 내고 하루 더 지남", applies: false, expected: `${josa(fee, "이", "가")} ${s(3)}원에서 더 늘지 않는다` },
  ] };
}

/** "영수증 사진을 올려야 공과금을 등록할 수 있다" */
function photoToAdd(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]*(?:사진|영수증|파일|증빙))[을를] (?:올려|첨부해|붙여)야 ([가-힣]+)[을를] (등록|신청|접수|제출)할 수 있다/);
  if (!m) return undefined;
  const [, proof, what, act] = m;
  return { axis: "정상", note: `${josa(proof, "이", "가")} 있어야 ${act}`, ask: `${josa(proof, "을", "를")} 읽을 수 없거나 금액이 다르면`, points: [
    { label: `${proof} 있음`, value: `${josa(proof, "을", "를")} 하나 올림`, applies: true, expected: `${josa(what, "을", "를")} ${act}할 수 있다` },
    { label: `${proof} 없음`, value: `${proof} 없이 나머지만 채움`, applies: false, expected: `${josa(what, "을", "를")} ${act}할 수 없다` },
    { label: "올렸다가 지움", value: `${josa(proof, "을", "를")} 올렸다가 지움`, applies: false, expected: `${josa(what, "을", "를")} ${act}할 수 없다` },
    { label: "올리다가 끊김", value: `${josa(proof, "을", "를")} 올리는 중에 인터넷이 끊김`, applies: false, expected: `${proof} 없이 ${act}되지 않는다` },
  ] };
}

/** "당번은 다른 사람과 바꿀 수 있고 상대가 수락해야 바뀐다" */
function swapIfAccepted(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (?:다른 사람과|서로) 바꿀 수 있고,? (?:상대|상대방)[이가] (수락|승인|동의)해야 바뀐다/);
  if (!m) return undefined;
  const [, what, ok] = m;
  return { axis: "정상", note: `${ok}해야 바뀌는 ${what}`, ask: `상대가 답하지 않은 채 ${what} 날이 되면`, points: [
    { label: ok, value: `바꾸자고 하고 상대가 ${ok}함`, applies: true, expected: `두 사람의 ${josa(what, "이", "가")} 서로 바뀐다` },
    { label: "답하기 전", value: "바꾸자고 했지만 상대가 아직 답하지 않음", applies: false, expected: `${josa(what, "이", "가")} 그대로다` },
    { label: "거절", value: "상대가 거절함", applies: false, expected: `${josa(what, "이", "가")} 그대로다` },
    { label: "요청을 거둠", value: `바꾸자고 한 것을 거둔 뒤 상대가 ${josa(ok, "을", "를")} 누름`, applies: false, expected: `${josa(what, "이", "가")} 그대로다` },
  ] };
}

/** "청소를 끝내면 사진을 올리고, 두 명이 확인하면 완료된다" */
function needTwoOk(text: string): Situations | undefined {
  const m = text.match(/(두|세|\d+) ?(?:명|사람)[이가] (확인|승인|동의)하면 (?:([가-힣]+)[이가] )?(완료|확정|승인)된다/);
  if (!m) return undefined;
  const n = ({ 두: 2, 세: 3 } as Record<string, number>)[m[1]] ?? Number(m[1]);
  if (n < 2) return undefined;
  const [, , ok, , done] = m;
  return { axis: "경계값", note: `${n}명이 ${ok}하면 ${done}`, ask: `${ok}할 사람이 ${n}명보다 적거나 아무도 ${ok}하지 않으면`, points: [
    { label: `${n - 1}명`, value: `${n - 1}명이 ${ok}`, applies: false, expected: `${done}되지 않는다` },
    { label: `${n}명`, value: `${n}명이 ${ok}`, applies: true, expected: `${done}된다` },
    { label: "같은 사람이 여러 번", value: `한 사람이 ${n}번 ${ok}`, applies: false, expected: `한 명으로 세어 ${done}되지 않는다` },
    { label: "스스로 함", value: `맡은 사람이 자기 것을 ${ok}`, applies: false, open: true, expected: "한 명으로 세는지 기록해 PM에게 확인한다" },
  ] };
}

/** "손님은 한 달에 3박까지만 잘 수 있다" */
function nightsAMonth(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] 한 달에 (\d+)박까지만? (?:잘|묵을|머물) 수 있다/);
  if (!m) return undefined;
  const [, who, d] = m;
  const n = Number(d);
  return { axis: "경계값", note: `${who} 한 달에 ${n}박`, ask: `여러 ${josa(who, "이", "가")} 오면 사람마다 세는지, 부른 사람마다 세는지에 따라`, points: [
    { label: `${n}박`, value: `같은 달에 ${n}박째`, applies: true, expected: "잘 수 있다" },
    { label: `${n + 1}박`, value: `같은 달에 ${n + 1}박째`, applies: false, expected: "잘 수 없다" },
    { label: "달이 걸침", value: `이번 달 ${n}박을 다 쓰고 마지막 날부터 다음 달 1일까지 1박`, applies: true, open: true, expected: "어느 달로 세는지 기록해 PM에게 확인한다" },
    { label: "다음 달", value: `지난달 ${n}박을 다 쓴 ${who}, 다음 달 2일`, applies: true, expected: "잘 수 있다" },
  ] };
}

/** "퇴실은 한 달 전에 알려야 한다" */
function tellAhead(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (?:적어도 |최소 )?한 달 전(?:에|까지) (?:알려야|말해야|신청해야|통보해야) 한다/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "경계값", note: `${what} 한 달 전에 알림`, ask: "한 달 전보다 늦게 알리면", points: [
    { label: "꼭 한 달 전", value: `3월 15일 ${josa(what, "을", "를")} 2월 15일에 알림`, applies: true, expected: "받아 준다" },
    { label: "하루 늦음", value: `3월 15일 ${josa(what, "을", "를")} 2월 16일에 알림`, applies: false, expected: "한 달 전에 알린 것으로 치지 않는다" },
    { label: "같은 날이 없는 달", value: `3월 31일 ${josa(what, "을", "를")} 2월 28일에 알림`, applies: true, open: true, expected: "받아 주는지 기록해 PM에게 확인한다" },
    { label: "날짜를 바꿈", value: `알린 뒤 ${what} 날짜를 일주일 앞당김`, applies: true, open: true, expected: "다시 한 달을 세는지 기록해 PM에게 확인한다" },
  ] };
}

/** "보증금은 퇴실하고 7일 안에 돌려준다" */
function giveBackIn(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+금)[은는] ([가-힣]+)(?:하고|한 뒤|한 후|하면) (\d+)일 (?:안에|이내에|내에) (?:돌려준다|환불한다|반환한다)/);
  if (!m) return undefined;
  const [, money, when, d] = m;
  return { axis: "경계값", note: `${when} 뒤 ${d}일 안에 ${money}`, ask: `${when}한 날을 첫날로 세는지, 쉬는 날도 세는지에 따라`, points: [
    { label: `${d}일째`, value: `${when}한 지 ${d}일째`, applies: true, expected: `${josa(money, "이", "가")} 들어와 있다` },
    { label: "아직 안 됨", value: `${when}한 날 ${josa(money, "을", "를")} 확인`, applies: true, open: true, expected: `돌려줄 날짜를 알 수 있는지 기록해 PM에게 확인한다` },
    { label: `${d}일이 지나도 안 들어옴`, value: `${when}한 지 ${Number(d) + 1}일째인데 계좌가 틀려 돌려주지 못함`, applies: false, open: true, expected: "누구에게 어떻게 알리는지 기록해 PM에게 확인한다" },
  ] };
}

/** "파손이 있으면 보증금에서 수리비를 뺀다" */
function minusRepair(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] 있으면 ([가-힣]+금)에서 ([가-힣]+)[을를] (?:뺀다|제한다|공제한다|차감한다)/);
  if (!m) return undefined;
  const [, bad, money, fee] = m;
  return { axis: "경계값", note: `${josa(bad, "이", "가")} 있으면 ${money}에서 ${fee} 뺌`, ask: `${josa(fee, "이", "가")} ${money}보다 많으면`, points: [
    { label: `${bad} 있음`, value: `${money} 500,000원, ${fee} 30,000원`, applies: true, expected: "470,000원을 돌려준다" },
    { label: `${bad} 없음`, value: `${money} 500,000원, ${bad} 없음`, applies: false, expected: "500,000원을 돌려준다" },
    { label: `${josa(fee, "과", "와")} 같음`, value: `${money} 500,000원, ${fee} 500,000원`, applies: true, expected: "돌려주는 돈이 0원이다" },
    { label: "여러 번 뺌", value: `${money} 500,000원, ${fee} 30,000원과 20,000원`, applies: true, expected: "450,000원을 돌려준다" },
  ] };
}

/** "검진 전날 밤 9시부터 금식해야 하고 저녁 6시에 알림을 보낸다" */
function fastFrom(text: string): Situations | undefined {
  const m = text.match(/^(?:([가-힣]+) )?전날 (밤|저녁) (\d+)시부터 (금식|금주)해야 하고,? (?:같은 날 )?(오후|저녁) (\d+)시에 (?:알림을 보낸다|알려 준다)/);
  if (!m) return undefined;
  const [, what = "검사", , from, rule, , at] = m;
  const h = Number(at) + 12;
  return { axis: "경계값", note: `${rule} 알림`, ask: `알림을 보낸 뒤에 ${josa(what, "을", "를")} 예약하거나 날짜를 바꾸면`, points: [
    { label: "보내기 직전", value: `전날 ${h - 1}:59`, applies: false, expected: "알림이 오지 않는다" },
    { label: "보내는 때", value: `전날 ${h}:00`, applies: true, expected: `알림이 오고, 밤 ${from}시부터 ${rule}이라고 적혀 있다` },
    { label: "취소한 사람", value: `${josa(what, "을", "를")} 취소한 사람, 전날 ${h}:00`, applies: false, expected: "알림이 오지 않는다" },
    { label: "알림을 끈 사람", value: `알림을 꺼 둔 사람, 전날 ${h}:00`, applies: true, open: true, expected: `${rule}을 어떻게 알리는지 기록해 PM에게 확인한다` },
  ] };
}

/** "수면 내시경을 고르면 보호자 연락처를 적어야 한다" */
function pickNeeds(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[을를] (고르|선택하)면 ([가-힣 ]+?)[을를] (적어|입력해|올려|넣어)야 한다/);
  if (!m) return undefined;
  const [, pick, , need, put] = m;
  const act = ({ 적어: "적", 입력해: "입력하", 올려: "올리", 넣어: "넣" } as Record<string, string>)[put];
  const none = act + (/하|리/.test(act.slice(-1)) ? "지" : "지");
  return { axis: "정상", note: `${pick}에 필요한 ${need}`, ask: `${josa(need, "이", "가")} 틀렸는지 어떻게 확인하는지에 따라`, points: [
    { label: "둘 다 함", value: `${pick} 고름, ${need} 있음`, applies: true, expected: "다음으로 넘어간다" },
    { label: "비워 둠", value: `${pick} 고름, ${need} 비움`, applies: false, expected: `넘어가지 않고 ${josa(need, "을", "를")} ${put}야 한다고 나온다` },
    { label: "고르지 않음", value: `${pick} 고르지 않음, ${need} 비움`, applies: false, expected: `${josa(need, "을", "를")} ${none} 않아도 넘어간다` },
    { label: "골랐다가 바꿈", value: `${josa(pick, "을", "를")} 골랐다가 취소, ${need} 비움`, applies: false, expected: `${josa(need, "을", "를")} ${none} 않아도 넘어간다` },
  ] };
}

/** "혈압약을 먹는 사람에게는 당일 아침에 약을 먹으라고 안내한다" */
function tellSome(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?) 사람에게는 (당일|전날) (아침|저녁|점심)에 ([가-힣 ]+?)(?:으)?라고 (?:안내한다|알려 준다)/);
  if (!m) return undefined;
  const [, who, day, when, what] = m;
  return { axis: "정상", note: `${who} 사람에게 하는 안내`, ask: `누가 ${who} 사람인지 어디서 알 수 있는지에 따라`, points: [
    { label: "해당하는 사람", value: `${who} 사람, ${day} ${when}`, applies: true, expected: `${what}으라는 안내가 온다` },
    { label: "해당하지 않는 사람", value: `그렇지 않은 사람, ${day} ${when}`, applies: false, expected: "안내가 오지 않는다" },
    { label: "나중에 고침", value: `처음에는 아니라고 했다가 ${who} 사람이라고 고침`, applies: true, expected: "고친 대로 안내가 온다" },
  ] };
}

/** "문진표는 검진 전날까지 작성해야 한다" */
function byTheEve(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] ([가-힣]+) 전날까지 (작성|제출|입력|신청)해야 한다/);
  if (!m) return undefined;
  const [, what, day, act] = m;
  return { axis: "경계값", note: `${day} 전날까지 ${what}`, ask: `${josa(what, "을", "를")} ${act}하지 않고 ${day} 날에 오면`, points: [
    { label: "전날 끝", value: `${day} 전날 23:59`, applies: true, expected: `${act}할 수 있다` },
    { label: "당일이 됨", value: `${day} 날 00:00`, applies: false, open: true, expected: `${act}할 수 있는지, 늦었다고 나오는지 기록해 PM에게 확인한다` },
    { label: "쓰다가 멈춤", value: `절반만 채우고 닫았다가 전날 다시 엶`, applies: true, open: true, expected: "채운 데까지 남아 있는지 기록해 PM에게 확인한다" },
    { label: "날짜를 미룸", value: `${act}하지 않은 채 ${day} 날짜를 일주일 뒤로 바꿈`, applies: true, expected: `바뀐 날의 전날까지 ${act}할 수 있다` },
  ] };
}

/** "접수하면 번호표가 나오고 앞에 몇 명이 있는지 보인다" */
function ticketAhead(text: string): Situations | undefined {
  const m = text.match(/^접수하면 (번호표|대기표|순번)[이가]? 나오고,? 앞에 몇 (명|팀)이 있는지 보인다/);
  if (!m) return undefined;
  const [, t, u] = m;
  return { axis: "정상", note: `${josa(t, "과", "와")} 앞에 있는 사람 수`, ask: "부를 때 자리에 없으면", points: [
    { label: "첫 번째", value: `기다리는 사람이 없을 때 접수`, applies: true, expected: `앞에 0${u}으로 보인다` },
    { label: "세 번째", value: `앞에 2${u}이 있을 때 접수`, applies: true, expected: `앞에 2${u}으로 보인다` },
    { label: "앞이 빠짐", value: `앞에 2${u}이 있다가 한 ${u}이 불림`, applies: true, expected: `앞에 1${u}으로 바뀐다` },
    { label: "앞에서 취소", value: `앞에 2${u}이 있다가 한 ${u}이 취소`, applies: true, expected: `앞에 1${u}으로 바뀐다` },
    { label: "두 번 접수", value: "이미 접수한 사람이 다시 접수", applies: false, expected: `${josa(t, "이", "가")} 하나 더 나오지 않는다` },
  ] };
}

/** "검사를 모두 마쳐야 귀가 안내가 나온다" */
function allThenShow(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[을를] 모두 (마쳐|끝내|완료해)야 ([가-힣 ]+?)[이가] (?:나온다|보인다|열린다)/);
  if (!m) return undefined;
  const [, each, , show] = m;
  return { axis: "경계값", note: `${josa(each, "을", "를")} 모두 마친 뒤 ${show}`, ask: `건너뛰거나 못 받은 ${josa(each, "이", "가")} 있으면`, points: [
    { label: "하나 남음", value: `${each} 5개 중 4개를 마침`, applies: false, expected: `${josa(show, "이", "가")} 나오지 않는다` },
    { label: "모두 마침", value: `${each} 5개 중 5개를 마침`, applies: true, expected: `${josa(show, "이", "가")} 나온다` },
    { label: "순서를 바꿈", value: `${each} 5개를 다른 순서로 모두 마침`, applies: true, expected: `${josa(show, "이", "가")} 나온다` },
    { label: "마친 뒤 하나 더함", value: `모두 마친 뒤 ${josa(each, "이", "가")} 하나 추가됨`, applies: true, open: true, expected: `${josa(show, "이", "가")} 사라지는지 기록해 PM에게 확인한다` },
  ] };
}

/** "결과는 검진일로부터 14일 뒤에 앱으로 볼 수 있다" */
function openAfterDays(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] ([가-힣]+일)(?:로부터|부터|에서) (\d+)일 (?:뒤|후)(?:에|부터) (?:[가-힣]+(?:으로|로|에서) )?볼 수 있다/);
  if (!m) return undefined;
  const [, what, base, d] = m;
  const n = Number(d);
  const on = (k: number) => { const t = new Date(Date.UTC(2026, 2, 2 + k)); return t.getUTCMonth() + 1 + "월 " + t.getUTCDate() + "일"; };
  return { axis: "경계값", note: `${base}에서 ${n}일 뒤 ${what}`, ask: `${josa(what, "이", "가")} 늦어지면`, points: [
    { label: "하루 전", value: `${base} ${on(0)}, 오늘 ${on(n - 1)}`, applies: false, expected: `${josa(what, "을", "를")} 볼 수 없다` },
    { label: `${n}일 뒤`, value: `${base} ${on(0)}, 오늘 ${on(n)}`, applies: true, expected: `${josa(what, "을", "를")} 볼 수 있다` },
    { label: "아직인 때 열어 봄", value: `${base} ${on(0)}, 오늘 ${on(1)}`, applies: false, open: true, expected: "언제부터 볼 수 있는지 나오는지 기록해 PM에게 확인한다" },
  ] };
}

/** "정상 범위를 벗어난 수치는 빨간색으로 표시한다" */
function outOfRange(text: string): Situations | undefined {
  const m = text.match(/^(정상|기준|적정) 범위를 벗어난 ([가-힣]+)[은는] (빨간색|노란색|주황색)으로 (?:표시한다|보여 준다)/);
  if (!m) return undefined;
  const [, ok, what, color] = m;
  return { axis: "경계값", note: `${ok} 범위를 벗어난 ${what}`, ask: `색을 구별하기 어려운 사람에게 어떻게 알리는지, ${ok} 범위가 성별·나이마다 다른지에 따라`, points: [
    { label: "가장 높은 값", value: `${ok} 범위 70~99, ${what} 99`, applies: false, expected: `${color}이 아니다` },
    { label: "바로 위", value: `${ok} 범위 70~99, ${what} 100`, applies: true, expected: `${color}이다` },
    { label: "가장 낮은 값", value: `${ok} 범위 70~99, ${what} 70`, applies: false, expected: `${color}이 아니다` },
    { label: "바로 아래", value: `${ok} 범위 70~99, ${what} 69`, applies: true, expected: `${color}이다` },
    { label: "값이 없음", value: `${what} 없음(검사하지 않음)`, applies: false, expected: `${color}이 아니다` },
  ] };
}

/** "작년 결과와 나란히 비교할 수 있다" */
function besideLast(text: string): Situations | undefined {
  const m = text.match(/^(작년|지난번|지난달|지난해) ([가-힣]+)[과와] (?:나란히 )?비교할 수 있다/);
  if (!m) return undefined;
  const [, when, what] = m;
  return { axis: "정상", note: `${when} ${josa(what, "과", "와")} 비교`, ask: `${when} ${josa(what, "이", "가")} 없는 사람에게 무엇을 보여 주는지에 따라`, points: [
    { label: "둘 다 있음", value: `${josa(when, "과", "와")} 이번 ${josa(what, "이", "가")} 모두 있음`, applies: true, expected: `같은 항목끼리 나란히 보인다` },
    { label: `${when} 것 없음`, value: `${when} ${josa(what, "이", "가")} 없음`, applies: true, open: true, expected: "이번 것만 보이는지 기록해 PM에게 확인한다" },
    { label: "항목이 다름", value: `이번에 새로 더한 항목`, applies: true, expected: `${when} 자리에 다른 항목의 값이 들어가지 않는다` },
  ] };
}

/** "결과지는 생년월일을 입력해야 열린다" */
function birthToOpen(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (생년월일|비밀번호)[을를] (?:입력해|넣어)야 (?:열린다|볼 수 있다)/);
  if (!m) return undefined;
  const [, what, key] = m;
  return { axis: "정상", note: `${key} 넣어야 열리는 ${what}`, ask: `${josa(key, "을", "를")} 여러 번 틀리면`, points: [
    { label: "맞음", value: `맞는 ${key}`, applies: true, expected: `${josa(what, "이", "가")} 열린다` },
    { label: "틀림", value: `틀린 ${key}`, applies: false, expected: `${josa(what, "이", "가")} 열리지 않는다` },
    { label: "비움", value: `${key} 비움`, applies: false, expected: `${josa(what, "이", "가")} 열리지 않는다` },
    { label: "다른 사람 것", value: `다른 사람의 ${josa(what, "을", "를")} 내 ${josa(key, "으로", "로")} 열려고 함`, applies: false, expected: `${josa(what, "이", "가")} 열리지 않는다` },
  ] };
}

/** "공단 검진 대상자는 본인 부담금이 없다" */
function freeForThem(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+? 대상자)[은는] ([가-힣 ]*(?:부담금|요금|비용|수수료))[이가] 없다/);
  if (!m) return undefined;
  const [, who, fee] = m;
  return { axis: "정상", note: `${who} ${fee}`, ask: `${who}인지 어떻게 확인하는지에 따라`, points: [
    { label: "대상자", value: `${who}`, applies: true, expected: `${josa(fee, "이", "가")} 0원이다` },
    { label: "대상자 아님", value: `${who} 아님`, applies: false, expected: `${josa(fee, "이", "가")} 0원이 아니다` },
    { label: "돈을 내는 것을 더함", value: `${josa(who, "이", "가")} 돈을 내는 항목을 하나 더함`, applies: true, open: true, expected: "더한 항목의 값만 나오는지 기록해 PM에게 확인한다" },
  ] };
}

/** "사진을 찍으면 식물 이름을 세 가지 추천한다" */
function suggestSome(text: string): Situations | undefined {
  const m = text.match(/^(사진|그림)[을를] (찍으|올리)면 ([가-힣 ]+?)[을를] (두|세|네|다섯|\d+) ?(?:가지|개) 추천한다/);
  if (!m) return undefined;
  const [, pic, , what, num] = m;
  const n = ({ 두: 2, 세: 3, 네: 4, 다섯: 5 } as Record<string, number>)[num] ?? Number(num);
  return { axis: "정상", note: `${josa(pic, "으로", "로")} ${what} ${n}가지 추천`, ask: "추천한 것 가운데 맞는 것이 없으면", points: [
    { label: "잘 보이는 사진", value: `알아볼 수 있는 ${pic}`, applies: true, expected: `서로 다른 ${josa(what, "이", "가")} ${n}가지 보인다` },
    { label: "흐린 사진", value: `흔들려 알아볼 수 없는 ${pic}`, applies: true, open: true, expected: `몇 가지가 보이는지 기록해 PM에게 확인한다` },
    { label: "엉뚱한 사진", value: `${josa(what, "과", "와")} 상관없는 ${pic}`, applies: false, open: true, expected: `추천하는지, 찾지 못했다고 하는지 기록해 PM에게 확인한다` },
    { label: "고르지 않음", value: "추천한 것을 고르지 않고 닫음", applies: true, expected: `${josa(what, "이", "가")} 저절로 정해지지 않는다` },
  ] };
}

/** "같은 이름의 식물을 등록하면 뒤에 번호가 붙는다" */
function numberedName(text: string): Situations | undefined {
  const m = text.match(/^같은 이름의 ([가-힣]+)[을를] (등록|저장|추가)하면 (?:이름 )?뒤에 (?:번호|숫자)가 붙는다/);
  if (!m) return undefined;
  const [, what, act] = m;
  return { axis: "정상", note: `같은 이름의 ${what}`, ask: `띄어쓰기나 대소문자만 다른 이름도 같은 이름으로 보는지에 따라`, points: [
    { label: "처음", value: `"몬스테라"를 처음 ${act}`, applies: false, expected: "번호 없이 몬스테라로 나온다" },
    { label: "두 번째", value: `"몬스테라"를 한 번 더 ${act}`, applies: true, expected: "뒤에 번호가 붙어 앞의 것과 구별된다" },
    { label: "세 번째", value: `"몬스테라"를 세 번째로 ${act}`, applies: true, expected: "앞의 두 이름과 다른 번호가 붙는다" },
    { label: "가운데를 지운 뒤", value: `세 개 가운데 두 번째를 지우고 다시 ${act}`, applies: true, expected: "남아 있는 이름과 겹치지 않는다" },
  ] };
}

/** "물 주는 날 아침 9시에 알림을 보낸다" */
function dayAlarm(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+? 날) (아침|오전|오후|저녁) (\d+)시에 알림을 보낸다/);
  if (!m) return undefined;
  const [, day, half, hour] = m;
  const h = Number(hour) + (/오후|저녁/.test(half) && Number(hour) < 12 ? 12 : 0);
  const p2 = (n: number) => String(n).padStart(2, "0");
  return { axis: "경계값", note: `${day} ${half} ${hour}시 알림`, ask: `같은 날 알릴 것이 여러 개면 한 번에 보내는지에 따라`, points: [
    { label: "보내기 직전", value: `${day} ${p2(h - 1)}:59`, applies: false, expected: "알림이 오지 않는다" },
    { label: "보내는 때", value: `${day} ${p2(h)}:00`, applies: true, expected: "알림이 한 번 온다" },
    { label: "다른 날", value: `${day}이 아닌 날 ${p2(h)}:00`, applies: false, expected: "알림이 오지 않는다" },
    { label: "이미 함", value: `${day} ${p2(h)}시 전에 이미 마침`, applies: false, open: true, expected: "알림이 오는지 기록해 PM에게 확인한다" },
  ] };
}

/** "물을 주면 다음 물 주는 날이 7일 뒤로 바뀐다" */
function nextAfterDone(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?면) 다음 ([가-힣 ]+? 날)이 (\d+)일 뒤로 (?:바뀐다|정해진다|옮겨진다)/);
  if (!m) return undefined;
  const [, done, day, d] = m;
  const did = done.replace(/주면$/, "줌").replace(/하면$/, "함").replace(/면$/, "");
  const on = (k: number) => { const t = new Date(Date.UTC(2026, 2, 10 + k)); return t.getUTCMonth() + 1 + "월 " + t.getUTCDate() + "일"; };
  const n = Number(d);
  return { axis: "경계값", note: `${done} ${n}일 뒤`, ask: `잘못 눌렀을 때 되돌릴 수 있는지에 따라`, points: [
    { label: "제날짜에", value: `3월 10일이 ${day}, 3월 10일에 ${did}`, applies: true, expected: `다음은 ${on(n)}이다` },
    { label: "일찍", value: `3월 10일이 ${day}, 3월 8일에 ${did}`, applies: true, expected: `다음은 ${on(n - 2)}이다` },
    { label: "늦게", value: `3월 10일이 ${day}, 3월 12일에 ${did}`, applies: true, expected: `다음은 ${on(n + 2)}이다` },
    { label: "하루에 두 번", value: `3월 10일에 두 번 ${did}`, applies: true, expected: `다음은 ${on(n)} 그대로다` },
  ] };
}

/** "물 주기를 미루면 다음 날 다시 알려 준다" */
function snoozeDay(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[을를] 미루면 다음 날 다시 (?:알려 준다|알린다|알림을 보낸다)/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "정상", note: `${josa(what, "을", "를")} 미룸`, ask: `몇 번까지 미룰 수 있는지에 따라`, points: [
    { label: "한 번 미룸", value: `오늘 ${josa(what, "을", "를")} 미룸`, applies: true, expected: "다음 날 알림이 한 번 온다" },
    { label: "이어서 미룸", value: `다음 날에도 ${josa(what, "을", "를")} 미룸`, applies: true, expected: "그다음 날 다시 알림이 온다" },
    { label: "미룬 뒤 마침", value: `미룬 날 저녁에 ${josa(what, "을", "를")} 마침`, applies: false, expected: "다음 날 알림이 오지 않는다" },
    { label: "미루지도 하지도 않음", value: "알림을 그냥 닫음", applies: true, open: true, expected: "다음 날 알려 주는지 기록해 PM에게 확인한다" },
  ] };
}

/** "비 오는 날에는 밖에 둔 식물의 알림을 보내지 않는다" */
function rainQuiet(text: string): Situations | undefined {
  const m = text.match(/^(비|눈) 오는 날에는 ([가-힣 ]+?)의 알림을 보내지 않는다/);
  if (!m) return undefined;
  const [, wet, what] = m;
  return { axis: "정상", note: `${wet} 오는 날 ${what} 알림`, ask: `날씨를 어디 기준으로 언제 확인하는지에 따라`, points: [
    { label: "해당함", value: `${wet} 오는 날, ${what}`, applies: true, expected: "알림이 오지 않는다" },
    { label: "맑은 날", value: `맑은 날, ${what}`, applies: false, expected: "알림이 온다" },
    { label: "다른 것", value: `${wet} 오는 날, ${josa(what, "이", "가")} 아닌 것`, applies: false, expected: "알림이 온다" },
    { label: "예보만 있음", value: `${josa(wet, "이", "가")} 온다고 했지만 오지 않은 날, ${what}`, applies: true, open: true, expected: "알림이 오는지 기록해 PM에게 확인한다" },
  ] };
}

/** "겨울에는 물 주는 간격이 두 배가 된다" */
function seasonTimes(text: string): Situations | undefined {
  const m = text.match(/^(봄|여름|가을|겨울)에는 ([가-힣 ]*간격)이 (두|세|\d+) ?배가 된다/);
  if (!m) return undefined;
  const [, season, what, num] = m;
  const n = ({ 두: 2, 세: 3 } as Record<string, number>)[num] ?? Number(num);
  return { axis: "경계값", note: `${season} ${what} ${n}배`, ask: `${josa(season, "이", "가")} 몇 월 며칠부터 며칠까지인지에 따라`, points: [
    { label: `${season}`, value: `평소 간격 7일, ${season}`, applies: true, expected: `간격이 ${7 * n}일이다` },
    { label: `${season} 아님`, value: `평소 간격 7일, ${josa(season, "이", "가")} 아닌 때`, applies: false, expected: "간격이 7일이다" },
    { label: "철이 바뀌는 날에 걸침", value: `${season} 첫날 전에 정해진 다음 날짜`, applies: true, open: true, expected: "날짜가 다시 계산되는지 기록해 PM에게 확인한다" },
    { label: "직접 정한 간격", value: `간격을 직접 10일로 정함, ${season}`, applies: true, open: true, expected: `${10 * n}일이 되는지 10일 그대로인지 기록해 PM에게 확인한다` },
  ] };
}

/** "키는 0.1cm 단위로 적을 수 있다" */
function decimalStep(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] 0\.1 ?(cm|kg|mm|m|도|점) 단위로 (?:적을|입력할|기록할) 수 있다/);
  if (!m) return undefined;
  const [, what, u] = m;
  return { axis: "경계값", note: `${what} 0.1${u} 단위`, ask: `${josa(what, "을", "를")} 어디까지(가장 작은 값과 큰 값) 적을 수 있는지에 따라`, points: [
    { label: "소수 한 자리", value: `12.3${u}`, applies: true, expected: "적은 그대로 저장되고, 다시 열어도 같다" },
    { label: "정수", value: `12${u}`, applies: true, expected: "저장된다" },
    { label: "소수 두 자리", value: `12.34${u}`, applies: false, open: true, expected: "막는지 반올림하는지 기록해 PM에게 확인한다" },
    { label: "글자", value: `열두${u}`, applies: false, expected: "저장되지 않는다" },
    { label: "빼기", value: `-1${u}`, applies: false, expected: "저장되지 않는다" },
  ] };
}

/** "죽은 식물은 추억함으로 옮기고 알림을 끈다" */
function moveAndMute(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+) ([가-힣]+)[은는] ([가-힣]+?)(?:으로|로) 옮기고,? 알림을 끈다/);
  if (!m) return undefined;
  const [, state, what, box] = m;
  return { axis: "정상", note: `${state} ${what} ${box}`, ask: `${josa(box, "으로", "로")} 잘못 옮긴 ${josa(what, "을", "를")} 되돌릴 수 있는지에 따라`, points: [
    { label: "옮김", value: `${state} ${josa(what, "으로", "로")} 표시`, applies: true, expected: `${box}에 보이고 원래 목록에서 사라진다` },
    { label: "다음 알림 때", value: `옮긴 뒤 원래 알림이 올 때`, applies: true, expected: "알림이 오지 않는다" },
    { label: "기록", value: `옮기기 전에 사진과 기록이 3개 있음`, applies: true, open: true, expected: `${box}에서도 3개가 보이는지 기록해 PM에게 확인한다` },
    { label: "다른 것의 알림", value: `옮기지 않은 다른 ${what}`, applies: false, expected: "알림이 그대로 온다" },
  ] };
}

/** "가족과 식물을 함께 돌보면 물 준 사람의 이름이 남는다" */
function whoDidIt(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[과와] [가-힣]+[을를] 함께 ([가-힣]+)면 ([가-힣 ]+?) 사람의 이름이 (?:남는다|보인다|표시된다)/);
  if (!m) return undefined;
  const [, mate, , did] = m;
  return { axis: "정상", note: `${did} 사람의 이름`, ask: `함께하던 사람이 나가면 남은 이름을 어떻게 보여 주는지에 따라`, points: [
    { label: "내가 함", value: `내가 ${did} 때`, applies: true, expected: "내 이름이 남는다" },
    { label: `${josa(mate, "이", "가")} 함`, value: `${josa(mate, "이", "가")} ${did} 때`, applies: true, expected: `내 화면에도 ${mate}의 이름이 보인다` },
    { label: "거의 동시에", value: `둘이 1분 안에 이어서 함`, applies: true, open: true, expected: "두 번으로 남는지 기록해 PM에게 확인한다" },
    { label: "이름을 바꿈", value: `이름을 바꾼 뒤 예전 기록`, applies: true, open: true, expected: "바꾼 이름으로 보이는지 기록해 PM에게 확인한다" },
  ] };
}

/** "사진을 매주 올리면 자란 모습을 이어서 보여 준다" */
function weeklyPhotos(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[을를] (매일|매주|매달) 올리면 ([가-힣 ]+?)[을를] 이어서 보여 준다/);
  if (!m) return undefined;
  const [, pic, every, what] = m;
  const gap = ({ 매일: "하루", 매주: "한 주", 매달: "한 달" } as Record<string, string>)[every];
  return { axis: "정상", note: `${every} 올린 ${josa(pic, "으로", "로")} ${what} 보기`, ask: `${josa(pic, "이", "가")} 몇 장부터 이어서 보여 주는지에 따라`, points: [
    { label: "세 번 올림", value: `${every} 한 장씩 3장`, applies: true, expected: "올린 날짜 순서대로 3장이 이어진다" },
    { label: "한 장뿐", value: `${pic} 1장`, applies: true, open: true, expected: `무엇을 보여 주는지 기록해 PM에게 확인한다` },
    { label: "한 번 건너뜀", value: `가운데 ${josa(gap, "을", "를")} 빼고 올림`, applies: true, open: true, expected: "빠진 자리를 어떻게 보여 주는지 기록해 PM에게 확인한다" },
    { label: "예전 것을 나중에 올림", value: `지난달에 찍은 ${josa(pic, "을", "를")} 오늘 올림`, applies: true, open: true, expected: "찍은 날과 올린 날 중 무엇으로 줄 세우는지 기록해 PM에게 확인한다" },
  ] };
}

/** "팬클럽은 1년 동안 유지되고 끝나기 30일 전에 연장할 수 있다" */
function yearRenew(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (\d+)년 동안 유지되고,? 끝나기 (\d+)일 전(?:에|부터) (연장|갱신)할 수 있다/);
  if (!m) return undefined;
  const [, what, y, d, act] = m;
  const on = (k: number) => { const t = new Date(Date.UTC(2027, 3, 30 - k)); return t.getUTCMonth() + 1 + "월 " + t.getUTCDate() + "일"; };
  const n = Number(d);
  return { axis: "경계값", note: `${y}년 뒤 끝나는 ${josa(what, "을", "를")} ${act}`, ask: `미리 ${act}하면 새 기간이 언제부터 시작하는지, 끝난 뒤에도 ${act}할 수 있는지에 따라`, points: [
    { label: "너무 이름", value: `${on(0)}에 끝남, 오늘 ${on(n + 1)}`, applies: false, expected: `${act}할 수 없다` },
    { label: `${n}일 전`, value: `${on(0)}에 끝남, 오늘 ${on(n)}`, applies: true, expected: `${act}할 수 있다` },
    { label: "마지막 날", value: `${on(0)}에 끝남, 오늘 ${on(0)}`, applies: true, expected: `아직 ${what} 회원이고 ${act}할 수 있다` },
    { label: "끝난 다음 날", value: `${on(0)}에 끝남, 오늘 ${on(-1)}`, applies: false, expected: `${what} 회원이 아니다` },
  ] };
}

/** "한 사람이 계정 하나만 만들 수 있다" */
function oneAccount(text: string): Situations | undefined {
  const m = text.match(/^한 (?:사람|명)이 (계정|아이디)[을를]? (?:하나|한 개|1개)만 만들 수 있다/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "정상", note: `한 사람에 ${what} 하나`, ask: `같은 사람인지 무엇으로 알아보는지에 따라`, points: [
    { label: "처음", value: `${josa(what, "을", "를")} 처음 만듦`, applies: true, expected: "만들어진다" },
    { label: "다른 이메일로 또", value: `같은 사람이 다른 이메일로 ${josa(what, "을", "를")} 하나 더 만듦`, applies: false, expected: "만들어지지 않는다" },
    { label: "거의 동시에", value: `두 기기에서 동시에 만듦`, applies: false, expected: "하나만 만들어진다" },
    { label: "탈퇴한 뒤", value: `탈퇴하고 다시 만듦`, applies: true, open: true, expected: "바로 만들 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "회원 번호는 가입한 순서대로 정해진다" */
function joinOrder(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]*번호)[은는] (가입|등록|접수|신청)한 순서대로 (?:정해진다|매겨진다|붙는다)/);
  if (!m) return undefined;
  const [, no, act] = m;
  return { axis: "정상", note: `${act}한 순서대로 ${no}`, ask: `${josa(no, "을", "를")} 바꾸거나 다시 쓸 수 있는지에 따라`, points: [
    { label: "잇달아", value: `세 사람이 차례로 ${act}`, applies: true, expected: `먼저 ${act}한 사람의 ${josa(no, "이", "가")} 더 작다` },
    { label: "동시에", value: `두 사람이 동시에 ${act}`, applies: true, expected: `두 사람의 ${josa(no, "이", "가")} 서로 다르다` },
    { label: "가운데가 빠짐", value: `두 번째 사람이 빠진 뒤 새로 ${act}`, applies: true, expected: `남은 사람의 ${josa(no, "이", "가")} 바뀌지 않는다` },
    { label: "하다가 그만둠", value: `${act}하다가 그만둠`, applies: false, open: true, expected: `번호가 비는지 기록해 PM에게 확인한다` },
  ] };
}

/** "선예매는 팬클럽 회원만 할 수 있고 한 사람이 두 장까지 살 수 있다" */
function onlyMembersUpTo(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] ([가-힣 ]*회원)만 할 수 있고,? 한 (?:사람|명)이 (두|세|네|\d+) ?(장|개)까지 (?:살|예매할|신청할) 수 있다/);
  if (!m) return undefined;
  const [, what, who, num, u] = m;
  const n = ({ 두: 2, 세: 3, 네: 4 } as Record<string, number>)[num] ?? Number(num);
  return { axis: "경계값", note: `${who}만 ${n}${u}까지 ${what}`, ask: `취소하면 그만큼 다시 살 수 있는지에 따라`, points: [
    { label: `${n}${u}`, value: `${who}, ${n}${u}`, applies: true, expected: "살 수 있다" },
    { label: `${n + 1}${u}`, value: `${who}, ${n + 1}${u}`, applies: false, expected: "살 수 없다" },
    { label: "나누어 삼", value: `${who}, ${n}${josa(u, "을", "를")} 산 뒤 1${u} 더`, applies: false, expected: "살 수 없다" },
    { label: "회원 아님", value: `${who} 아님, 1${u}`, applies: false, expected: `${josa(what, "을", "를")} 할 수 없다` },
    { label: "주소로 바로 들어감", value: `${who} 아님, ${what} 화면 주소를 직접 엶`, applies: false, expected: `${josa(what, "을", "를")} 할 수 없다` },
  ] };
}

/** "예매 대기 중에 새로고침하면 순서가 맨 뒤로 밀린다" */
function refreshToBack(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+) 대기 중에 새로고침하면 (순서|순번)[이가]? 맨 뒤로 (?:밀린다|간다)/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "정상", note: `${what} 대기 중 새로고침`, ask: `인터넷이 잠깐 끊긴 것도 새로고침으로 보는지에 따라`, points: [
    { label: "그대로 기다림", value: "앞에 100명, 새로고침하지 않음", applies: false, expected: "순서가 앞으로만 줄어든다" },
    { label: "새로고침", value: "앞에 100명, 새로고침", applies: true, expected: "줄의 맨 뒤 순서가 된다" },
    { label: "미리 알림", value: `대기 화면을 처음 엶`, applies: true, open: true, expected: "새로고침하면 밀린다고 알려 주는지 기록해 PM에게 확인한다" },
    { label: "다른 앱을 봄", value: "다른 앱을 1분 보고 돌아옴", applies: false, open: true, expected: "순서가 그대로인지 기록해 PM에게 확인한다" },
    { label: "두 창", value: `같은 계정으로 창 두 개에서 대기`, applies: true, open: true, expected: "순서를 두 개 받는지 기록해 PM에게 확인한다" },
  ] };
}

/** "앨범을 한 장 살 때마다 팬사인회 응모권이 한 장 생긴다" */
function onePerBuy(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[을를] (?:한|1) ?(장|개|권|잔) 살 때마다 ([가-힣 ]+?)[이가] (?:한|1) ?(장|개) (?:생긴다|쌓인다|나온다)/);
  if (!m) return undefined;
  const [, buy, u, got, g] = m;
  return { axis: "경계값", note: `${buy} 1${u}에 ${got} 1${g}`, ask: `${josa(got, "이", "가")} 가장 많이 몇 ${g}까지 생기는지에 따라`, points: [
    { label: "하나", value: `${buy} 1${u}`, applies: true, expected: `${got} 1${g}` },
    { label: "한꺼번에 여럿", value: `${buy} 5${josa(u, "을", "를")} 한 번에`, applies: true, expected: `${got} 5${g}` },
    { label: "나누어 삼", value: `${buy} 2${u}, 3${u} 두 번에 나눔`, applies: true, expected: `${got} 모두 5${g}` },
    { label: "결제 실패", value: `${buy} 1${u}, 결제가 실패함`, applies: false, expected: `${josa(got, "이", "가")} 생기지 않는다` },
  ] };
}

/** "당첨자는 무작위로 50명을 뽑는다" */
function drawRandom(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+자)[은는] (?:무작위로|추첨으로) (\d+)명을 (?:뽑는다|정한다)/);
  if (!m) return undefined;
  const [, who, num] = m;
  const n = Number(num);
  return { axis: "경계값", note: `무작위로 ${who} ${n}명`, ask: `여러 번 응모한 사람이 뽑힐 가능성이 더 높은지에 따라`, points: [
    { label: "응모가 많음", value: `${n * 10}명 응모`, applies: true, expected: `서로 다른 ${n}명이 뽑힌다` },
    { label: "딱 맞음", value: `${n}명 응모`, applies: true, expected: `${n}명이 모두 뽑힌다` },
    { label: "모자람", value: `${n - 1}명 응모`, applies: true, open: true, expected: `${n - 1}명이 모두 뽑히는지 기록해 PM에게 확인한다` },
    { label: "여러 번 응모", value: `한 사람이 응모권 여러 장을 냄`, applies: false, expected: "한 사람이 두 번 뽑히지 않는다" },
    { label: "다시 뽑음", value: `같은 명단으로 한 번 더 뽑음`, applies: true, expected: "이미 알린 결과가 바뀌지 않는다" },
  ] };
}

/** "주문을 취소하면 응모권도 사라진다" */
function goneWithCancel(text: string): Situations | undefined {
  const m = text.match(/^(주문|예약|구매|결제)[을를] 취소하면 ([가-힣 ]+?)도 (?:사라진다|없어진다|취소된다)/);
  if (!m) return undefined;
  const [, buy, got] = m;
  return { axis: "정상", note: `${josa(buy, "을", "를")} 취소하면 ${got}도`, ask: `이미 쓴 ${josa(got, "은", "는")} 어떻게 되는지에 따라`, points: [
    { label: "모두 취소", value: `${josa(got, "이", "가")} 3개 생긴 ${josa(buy, "을", "를")} 취소`, applies: true, expected: "3개가 모두 사라진다" },
    { label: "일부만 취소", value: `${josa(got, "이", "가")} 3개 생긴 ${buy}에서 하나만 취소`, applies: true, expected: "2개가 남는다" },
    { label: "다른 것", value: `취소하지 않은 다른 ${buy}`, applies: false, expected: `그 ${josa(got, "은", "는")} 그대로다` },
    { label: "이미 씀", value: `${josa(got, "을", "를")} 쓴 뒤 취소`, applies: true, open: true, expected: "취소할 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "아티스트가 글을 올리면 바로 알림이 온다" */
function notifyOnPost(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[이가] (글|사진|영상|공지)[을를]? 올리면 바로 알림이 온다/);
  if (!m) return undefined;
  const [, who, what] = m;
  return { axis: "정상", note: `${josa(who, "이", "가")} ${what} 올리면 알림`, ask: `한밤중에도 보내는지에 따라`, points: [
    { label: "새로 올림", value: `${josa(who, "이", "가")} ${josa(what, "을", "를")} 올림`, applies: true, expected: "알림이 온다" },
    { label: "고침", value: `${josa(who, "이", "가")} 올린 ${josa(what, "을", "를")} 고침`, applies: false, open: true, expected: "다시 알리는지 기록해 PM에게 확인한다" },
    { label: "바로 지움", value: `올리고 1분 뒤 지운 ${josa(what, "을", "를")} 알림에서 누름`, applies: true, open: true, expected: `지워졌다고 알 수 있는지 기록해 PM에게 확인한다` },
    { label: "잇달아 올림", value: `1분에 5개를 올림`, applies: true, open: true, expected: "알림이 5번 오는지 하나로 묶이는지 기록해 PM에게 확인한다" },
    { label: "알림을 끔", value: `${who} 알림을 끈 사람`, applies: false, expected: "알림이 오지 않는다" },
  ] };
}

/** "욕설이 들어간 댓글은 자동으로 가려진다" */
function hideBadWords(text: string): Situations | undefined {
  const m = text.match(/^(욕설|비속어|금칙어|광고)[이가] (?:들어간|포함된|있는) ([가-힣]+?)[은는] 자동으로 (?:가려진다|숨겨진다)/);
  if (!m) return undefined;
  const [, bad, what] = m;
  return { axis: "정상", note: `${josa(bad, "이", "가")} 든 ${what}`, ask: `잘못 가려졌을 때 되돌려 달라고 할 수 있는지에 따라`, points: [
    { label: `${bad} 있음`, value: `${josa(bad, "이", "가")} 든 ${what}`, applies: true, expected: "다른 사람에게 가려져 보인다" },
    { label: `${bad} 없음`, value: `${josa(bad, "이", "가")} 없는 ${what}`, applies: false, expected: "그대로 보인다" },
    { label: "피해서 씀", value: `글자 사이에 점이나 숫자를 끼운 ${bad}`, applies: true, open: true, expected: "가려지는지 기록해 PM에게 확인한다" },
    { label: "비슷한 평범한 말", value: `${josa(bad, "과", "와")} 글자가 겹치는 평범한 말`, applies: false, expected: "그대로 보인다" },
    { label: "고쳐서 넣음", value: `올린 뒤 고쳐서 ${josa(bad, "을", "를")} 넣음`, applies: true, expected: "다른 사람에게 가려져 보인다" },
  ] };
}

/** "출석을 7일 이어서 하면 포인트 100점을 준다" */
function streakGift(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+?)[을를] (\d+)일 (?:이어서|연속으로|연달아) 하면 ([가-힣]+) ([\d,]+)(점|원|개)을? (?:준다|받는다)/);
  if (!m) return undefined;
  const [, what, d, gift, amount, u] = m;
  const n = Number(d);
  return { axis: "경계값", note: `${what} ${n}일 이어서`, ask: `${n + 1}일째부터 다시 1일로 세는지에 따라`, points: [
    { label: `${n - 1}일`, value: `${n - 1}일 이어서 ${what}`, applies: false, expected: `${josa(gift, "을", "를")} 받지 않는다` },
    { label: `${n}일`, value: `${n}일 이어서 ${what}`, applies: true, expected: `${gift} ${amount}${josa(u, "을", "를")} 받는다` },
    { label: "하루 빠짐", value: `${n - 1}일 하고 하루 빠진 뒤 다시 하루`, applies: false, expected: `${josa(gift, "을", "를")} 받지 않는다` },
    { label: "하루에 두 번", value: `${n - 1}일째에 ${josa(what, "을", "를")} 두 번`, applies: false, expected: "하루로 센다" },
    { label: "자정 앞뒤", value: `23:59와 00:01에 ${what}`, applies: true, expected: "이틀로 센다" },
  ] };
}

/** "제품 모델명을 모르면 사진으로 접수할 수 있다" */
function photoIfUnknown(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[을를] 모르면 사진으로 (접수|신청|등록|문의)할 수 있다/);
  if (!m) return undefined;
  const [, what, act] = m;
  return { axis: "정상", note: `${josa(what, "을", "를")} 모르면 사진으로 ${act}`, ask: `사진으로도 알아볼 수 없으면`, points: [
    { label: "아는 때", value: `${josa(what, "을", "를")} 적음, 사진 없음`, applies: true, expected: `${act}된다` },
    { label: "사진으로", value: `${josa(what, "을", "를")} 비우고 사진 1장`, applies: true, expected: `${act}된다` },
    { label: "둘 다 없음", value: `${what}도 사진도 없음`, applies: false, expected: `${act}되지 않고 무엇이 필요한지 알 수 있다` },
    { label: "흐린 사진", value: "글자를 읽을 수 없는 사진", applies: true, open: true, expected: `${act}되는지 기록해 PM에게 확인한다` },
  ] };
}

/** "방문 시간은 두 시간 단위로 고른다" */
function hourSlots(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]*시간)[은는] (한|두|세|네|\d+) ?시간 단위로 (?:고른다|선택한다|고를 수 있다)/);
  if (!m) return undefined;
  const [, what, num] = m;
  const n = ({ 한: 1, 두: 2, 세: 3, 네: 4 } as Record<string, number>)[num] ?? Number(num);
  const span = (from: number) => from + ":00~" + (from + n) + ":00";
  return { axis: "정상", note: `${what} ${n}시간 단위`, ask: `하루 가운데 몇 시부터 몇 시까지 고를 수 있는지에 따라`, points: [
    { label: "고를 수 있는 칸", value: `${josa(what, "을", "를")} 고르는 화면`, applies: true, expected: `칸마다 ${n}시간씩이고 서로 겹치거나 비지 않는다` },
    { label: "한 칸 고름", value: `${span(10)} 칸을 고름`, applies: true, expected: `고른 ${josa(what, "이", "가")} ${span(10)}로 보인다` },
    { label: "이미 지난 칸", value: `오늘 ${10 + n}:30에 ${span(10)} 칸을 고름`, applies: false, expected: "고를 수 없다" },
    { label: "다 찬 칸", value: `예약이 다 찬 ${span(10)} 칸`, applies: false, open: true, expected: "고를 수 없는지 기록해 PM에게 확인한다" },
  ] };
}

/** "같은 제품은 접수가 끝나기 전에 다시 접수할 수 없다" */
function oneOpenAtATime(text: string): Situations | undefined {
  const m = text.match(/^같은 ([가-힣]+)[은는] ([가-힣]+)[이가] 끝나기 전에 다시 ([가-힣]+)할 수 없다/);
  if (!m) return undefined;
  const [, what, job, act] = m;
  return { axis: "정상", note: `같은 ${what} 다시 ${act}`, ask: `먼저 한 ${josa(job, "을", "를")} 취소하면 바로 다시 ${act}할 수 있는지에 따라`, points: [
    { label: "진행 중", value: `${josa(job, "이", "가")} 진행 중인 ${josa(what, "을", "를")} 다시 ${act}`, applies: false, expected: `${act}되지 않는다` },
    { label: "끝난 뒤", value: `${josa(job, "이", "가")} 끝난 ${josa(what, "을", "를")} 다시 ${act}`, applies: true, expected: `${act}된다` },
    { label: "다른 것", value: `${josa(job, "이", "가")} 진행 중일 때 다른 ${josa(what, "을", "를")} ${act}`, applies: true, expected: `${act}된다` },
    { label: "연달아 누름", value: `${act} 단추를 빠르게 두 번 누름`, applies: false, expected: `${josa(job, "이", "가")} 하나만 생긴다` },
    { label: "같은 종류 두 대", value: `모델이 같은 ${what} 두 대를 각각 ${act}`, applies: true, open: true, expected: "둘 다 되는지 기록해 PM에게 확인한다" },
  ] };
}

/** "주말 방문은 추가 요금 2만원이 붙는다" */
function weekendExtra(text: string): Situations | undefined {
  const m = text.match(/^주말 ([가-힣]+)[은는] 추가 ?(요금|비용|금액) ([\d,]+만? ?원)[이가] 붙는다/);
  if (!m) return undefined;
  const [, what, fee, won] = m;
  return { axis: "경계값", note: `주말 ${what} 추가 ${fee} ${won}`, ask: `평일 공휴일에도 붙는지에 따라`, points: [
    { label: "금요일", value: `금요일 ${what}`, applies: false, expected: `추가 ${josa(fee, "이", "가")} 없다` },
    { label: "토요일", value: `토요일 ${what}`, applies: true, expected: `${won}이 더 붙는다` },
    { label: "일요일", value: `일요일 ${what}`, applies: true, expected: `${won}이 더 붙는다` },
    { label: "월요일", value: `월요일 ${what}`, applies: false, expected: `추가 ${josa(fee, "이", "가")} 없다` },
    { label: "평일로 바꿈", value: `토요일 ${josa(what, "을", "를")} 월요일로 바꿈`, applies: true, expected: `추가 ${josa(fee, "이", "가")} 빠진다` },
  ] };
}

/** "기사가 출발하면 도착 예정 시간을 알려 준다" */
function etaOnDepart(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] 출발하면 도착 예정 (시간|시각)을 (?:알려 준다|보여 준다|안내한다)/);
  if (!m) return undefined;
  const [, who, what] = m;
  return { axis: "정상", note: `${josa(who, "이", "가")} 출발하면 도착 예정 ${what}`, ask: `길이 막혀 늦어지면 다시 알려 주는지에 따라`, points: [
    { label: "출발 전", value: `${josa(who, "이", "가")} 아직 출발하지 않음`, applies: false, expected: `도착 예정 ${josa(what, "을", "를")} 알리지 않는다` },
    { label: "출발", value: `${josa(who, "이", "가")} 출발을 누름`, applies: true, expected: `도착 예정 ${josa(what, "을", "를")} 알려 준다` },
    { label: "늦어짐", value: `알린 ${what}보다 30분 늦어짐`, applies: true, open: true, expected: "새 예정을 알리는지 기록해 PM에게 확인한다" },
    { label: "잘못 누름", value: `출발을 눌렀다가 되돌림`, applies: true, open: true, expected: "이미 간 안내를 고쳐 알리는지 기록해 PM에게 확인한다" },
  ] };
}

/** "기사가 두 번 방문했는데 집에 없으면 접수가 취소된다" */
function cancelIfAbsent(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] (두|세|네|\d+) ?번 방문했는데 (?:집에 )?(?:아무도 )?없으면 ([가-힣]+)[이가] 취소된다/);
  if (!m) return undefined;
  const [, who, num, job] = m;
  const n = ({ 두: 2, 세: 3, 네: 4 } as Record<string, number>)[num] ?? Number(num);
  return { axis: "경계값", note: `${who} 방문 ${n}번 모두 없음`, ask: `취소된 뒤 출장비를 받는지에 따라`, points: [
    { label: `${n - 1}번`, value: `${n - 1}번 방문, 모두 집에 없음`, applies: false, expected: `${josa(job, "이", "가")} 그대로 남는다` },
    { label: `${n}번`, value: `${n}번 방문, 모두 집에 없음`, applies: true, expected: `${josa(job, "이", "가")} 취소된다` },
    { label: "마지막에 만남", value: `${n - 1}번 없었고 ${n}번째에 집에 있음`, applies: false, expected: `${josa(job, "이", "가")} 취소되지 않는다` },
    { label: `${josa(who, "이", "가")} 못 감`, value: `${josa(who, "이", "가")} 사정이 생겨 가지 못함`, applies: false, open: true, expected: "횟수로 세지 않는지 기록해 PM에게 확인한다" },
  ] };
}

/** "기사의 전화번호는 수리가 끝나면 보이지 않는다" */
function phoneHiddenAfter(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+?)(?:의)? (전화번호|연락처)[은는] ([가-힣]+)[이가] 끝나면 (?:보이지 않는다|숨긴다|가려진다)/);
  if (!m) return undefined;
  const [, who, what, job] = m;
  return { axis: "정상", note: `${josa(job, "이", "가")} 끝나면 ${who} ${what} 숨김`, ask: `끝난 뒤 물어볼 것이 있으면 어디로 연락하는지에 따라`, points: [
    { label: "끝나기 전", value: `${job} 진행 중`, applies: true, expected: `${who} ${josa(what, "이", "가")} 보인다` },
    { label: "끝난 뒤", value: `${josa(job, "이", "가")} 끝남`, applies: false, expected: `${who} ${josa(what, "이", "가")} 보이지 않는다` },
    { label: "켜 둔 화면", value: `${josa(what, "이", "가")} 보이는 화면을 켜 둔 채 ${josa(job, "이", "가")} 끝남, 새로고침`, applies: false, expected: `${josa(what, "이", "가")} 보이지 않는다` },
    { label: "지난 알림", value: `전에 받은 문자와 알림에 적힌 ${what}`, applies: true, open: true, expected: "남아 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "구입한 지 1년 안이면 무상으로 수리한다" */
function freeWithinYears(text: string): Situations | undefined {
  const m = text.match(/^(구입|구매|설치)한 지 (\d+)년 (?:안|이내)(?:이)?면 (?:무상|무료)(?:으)?로 (수리|교체|점검)(?:한다|해 준다)/);
  if (!m) return undefined;
  const [, from, y, act] = m;
  const n = Number(y);
  return { axis: "경계값", note: `${from} ${n}년 안 무상 ${act}`, ask: `${from}한 날을 무엇으로 확인하는지에 따라`, points: [
    { label: "마지막 날 전", value: `2026년 4월 10일 ${from}, ${2026 + n}년 4월 9일 접수`, applies: true, expected: `무상으로 ${act}한다` },
    { label: "딱 그날", value: `2026년 4월 10일 ${from}, ${2026 + n}년 4월 10일 접수`, applies: true, open: true, expected: `무상인지 기록해 PM에게 확인한다` },
    { label: "지난 뒤", value: `2026년 4월 10일 ${from}, ${2026 + n}년 4월 11일 접수`, applies: false, expected: `무상으로 ${act}하지 않는다` },
    { label: "접수 뒤 기간이 끝남", value: `${n}년이 되기 전에 접수하고 방문은 지난 뒤`, applies: true, open: true, expected: "어느 날을 기준으로 하는지 기록해 PM에게 확인한다" },
    { label: "영수증이 없음", value: `${from}한 날을 보여 줄 수 없음`, applies: true, open: true, expected: "어떻게 하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "고객 잘못으로 고장 나면 보증 기간이어도 요금을 받는다" */
function paidIfOwnFault(text: string): Situations | undefined {
  const m = text.match(/^(고객|사용자|손님) (?:잘못|과실|부주의)(?:으)?로 고장 ?나면 보증 기간이어도 (요금|비용|수리비)[을를] 받는다/);
  if (!m) return undefined;
  const [, who, fee] = m;
  return { axis: "정상", note: `${who} 잘못이면 보증 기간에도 ${fee}`, ask: `누가 어떤 기준으로 ${who} 잘못인지 정하는지에 따라`, points: [
    { label: `${who} 잘못`, value: `보증 기간, ${josa(who, "이", "가")} 떨어뜨림`, applies: true, expected: `${josa(fee, "을", "를")} 받는다` },
    { label: "그냥 고장", value: `보증 기간, 평소대로 쓰다가 고장`, applies: false, expected: `${josa(fee, "을", "를")} 받지 않는다` },
    { label: "보증이 끝남", value: `보증 기간이 지남, 평소대로 쓰다가 고장`, applies: true, expected: `${josa(fee, "을", "를")} 받는다` },
    { label: "인정하지 않음", value: `${josa(who, "이", "가")} 자기 잘못이 아니라고 함`, applies: true, open: true, expected: "어떻게 처리하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "견적이 제품값의 절반을 넘으면 새 제품을 권한다" */
function adviseNewIfHalf(text: string): Situations | undefined {
  const m = text.match(/^(견적|수리비)[이가] ([가-힣 ]+?)의 (?:절반|반)을 넘으면 ([가-힣 ]+?)[을를] 권한다/);
  if (!m) return undefined;
  const [, cost, price, advice] = m;
  return { axis: "경계값", note: `${josa(cost, "이", "가")} ${price}의 절반을 넘으면 ${advice}`, ask: `${josa(price, "을", "를")} 산 값으로 보는지 지금 파는 값으로 보는지에 따라`, points: [
    { label: "절반보다 조금", value: `${price} 600,000원, ${cost} 299,000원`, applies: false, expected: `${josa(advice, "을", "를")} 권하지 않는다` },
    { label: "딱 절반", value: `${price} 600,000원, ${cost} 300,000원`, applies: false, expected: `${josa(advice, "을", "를")} 권하지 않는다` },
    { label: "절반을 넘음", value: `${price} 600,000원, ${cost} 301,000원`, applies: true, expected: `${josa(advice, "을", "를")} 권한다` },
    { label: "그래도 수리", value: `권했지만 수리를 고름`, applies: true, open: true, expected: "수리를 이어서 할 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "수리하지 않아도 출장비 18,000원은 낸다" */
function feeEvenIfNot(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)하지 않아도 ([가-힣]+비) ([\d,]+)원은 (?:낸다|받는다|내야 한다)/);
  if (!m) return undefined;
  const [, act, fee, won] = m;
  return { axis: "정상", note: `${act}하지 않아도 ${fee}`, ask: `방문하기 전에 취소해도 ${josa(fee, "을", "를")} 내는지에 따라`, points: [
    { label: `${act}함`, value: `${josa(act, "을", "를")} 받음`, applies: true, expected: `${fee} ${won}원이 요금에 한 번만 들어간다` },
    { label: `${act} 안 함`, value: `방문했지만 ${josa(act, "을", "를")} 받지 않음`, applies: true, expected: `${fee} ${won}원만 낸다` },
    { label: "고장이 아님", value: "방문해 보니 고장이 아님", applies: true, expected: `${fee} ${won}원만 낸다` },
    { label: "무상 기간", value: `무상으로 ${josa(act, "을", "를")} 받음`, applies: true, open: true, expected: `${josa(fee, "을", "를")} 내는지 기록해 PM에게 확인한다` },
  ] };
}

/** "별점은 수리가 끝난 다음 날 한 번만 물어본다" */
function rateNextDayOnce(text: string): Situations | undefined {
  const m = text.match(/^(별점|후기|평가)[은는] ([가-힣]+)[이가] 끝난 다음 날 한 번만 (?:물어본다|묻는다|요청한다)/);
  if (!m) return undefined;
  const [, what, job] = m;
  return { axis: "정상", note: `${job} 다음 날 ${what} 한 번`, ask: `다음 날 몇 시에 묻는지에 따라`, points: [
    { label: "끝난 날", value: `${josa(job, "이", "가")} 오늘 끝남`, applies: false, expected: `${josa(what, "을", "를")} 묻지 않는다` },
    { label: "다음 날", value: `${josa(job, "이", "가")} 어제 끝남`, applies: true, expected: `${josa(what, "을", "를")} 한 번 묻는다` },
    { label: "답하지 않음", value: `어제 물었는데 답하지 않음`, applies: false, expected: "다시 묻지 않는다" },
    { label: "먼저 남김", value: `묻기 전에 스스로 ${josa(what, "을", "를")} 남김`, applies: false, open: true, expected: "그래도 묻는지 기록해 PM에게 확인한다" },
    { label: "두 건", value: `같은 날 ${josa(job, "이", "가")} 두 건 끝남`, applies: true, open: true, expected: "건마다 따로 묻는지 기록해 PM에게 확인한다" },
  ] };
}

/** "면회는 하루 전까지 예약해야 한다" */
function bookByDayBefore(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (하루|이틀|사흘|\d+일) 전까지 (예약|신청)해야 한다/);
  if (!m) return undefined;
  const [, what, when, act] = m;
  const n = ({ 하루: 1, 이틀: 2, 사흘: 3 } as Record<string, number>)[when] ?? parseInt(when);
  return { axis: "경계값", note: `${what} ${when} 전까지 ${act}`, ask: `급한 일이 있을 때 늦게 ${act}할 방법이 있는지에 따라`, points: [
    { label: `${when} 전`, value: `5월 20일 ${josa(what, "을", "를")} 5월 ${20 - n}일 23:59에 ${act}`, applies: true, expected: `${act}된다` },
    { label: "기한이 지남", value: `5월 20일 ${josa(what, "을", "를")} 5월 ${21 - n}일 00:00에 ${act}`, applies: false, expected: `${act}되지 않고 언제까지 해야 하는지 알 수 있다` },
    { label: `${act}하지 않고 옴`, value: `${act} 없이 5월 20일에 찾아옴`, applies: false, open: true, expected: "어떻게 안내하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "면회 시간은 30분이고 끝나기 5분 전에 알려 준다" */
function lengthAndWarn(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+) 시간은 (\d+)분이고,? 끝나기 (\d+)분 전에 (?:알려 준다|알린다|알림을 보낸다)/);
  if (!m) return undefined;
  const [, what, long, before] = m;
  const n = Number(long), k = Number(before);
  if (n >= 60 || k >= n) return undefined;
  const at = (x: number) => "14:" + String(x).padStart(2, "0");
  return { axis: "경계값", note: `${what} ${n}분, 끝나기 ${k}분 전 알림`, ask: `늦게 시작하면 끝나는 시각도 미뤄지는지에 따라`, points: [
    { label: "알리기 1분 전", value: `14:00에 시작, ${at(n - k - 1)}`, applies: false, expected: "아직 알리지 않는다" },
    { label: "알릴 때", value: `14:00에 시작, ${at(n - k)}`, applies: true, expected: "한 번 알린다" },
    { label: "끝날 때", value: `14:00에 시작, ${at(n)}`, applies: true, expected: `${what} 시간이 끝난다` },
    { label: "일찍 끝냄", value: `14:00에 시작, ${at(Math.max(1, n - k - 5))}에 끝냄`, applies: false, expected: "그 뒤로 알리지 않는다" },
  ] };
}

/** "식사량은 끼니마다 전부, 절반, 거의 못 드심 가운데 하나로 적는다" */
function oneOfChoices(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (끼니|날|방문|교대)마다 (.+?) (?:가운데|중) 하나로 (?:적는다|기록한다|고른다)/);
  if (!m) return undefined;
  const [, what, each, list] = m;
  const items = list.split(/\s*[,·]\s*/).map((x) => x.trim()).filter(Boolean);
  if (items.length < 2) return undefined;
  return { axis: "정상", note: `${each}마다 ${josa(what, "을", "를")} ${items.length}가지 가운데 하나로`, ask: `이미 적은 것을 나중에 고칠 수 있는지에 따라`, points: [
    { label: "하나씩 골라 봄", value: `${items.join(", ")} 항목을 차례로 고름`, applies: true, expected: "고른 것 하나만 저장된다" },
    { label: "둘을 고름", value: `${josa(items[0], "과", "와")} ${items[1]} 항목을 함께 고름`, applies: false, expected: "마지막에 고른 하나만 남는다" },
    { label: "고르지 않음", value: "아무것도 고르지 않고 저장", applies: false, expected: "저장되지 않고 무엇을 골라야 하는지 알 수 있다" },
    { label: "못 적은 때", value: `한 번 적지 않고 다음 ${josa(each, "이", "가")} 됨`, applies: true, open: true, expected: "적지 않은 것으로 보이는지, 0으로 보이는지 기록해 PM에게 확인한다" },
  ] };
}

/** "어르신이 넘어지면 보호자에게 바로 전화한다" */
function callAtOnce(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] (넘어지|다치|쓰러지)면 ([가-힣]+)에게 바로 (전화|연락)한다/);
  if (!m) return undefined;
  const [, who, how, whom, act] = m;
  const past = ({ 넘어지: "넘어짐", 다치: "다침", 쓰러지: "쓰러짐" } as Record<string, string>)[how];
  return { axis: "정상", note: `${josa(who, "이", "가")} ${past}`, ask: `몇 분 안에 ${act}해야 하는지, 받지 않으면 누구에게 ${act}하는지에 따라`, points: [
    { label: `${past}`, value: `낮에 ${josa(who, "이", "가")} ${past}`, applies: true, expected: `${whom}에게 ${act}한다` },
    { label: "한밤중", value: `새벽 3시에 ${josa(who, "이", "가")} ${past}`, applies: true, expected: `${whom}에게 ${act}한다` },
    { label: "받지 않음", value: `${josa(whom, "이", "가")} ${josa(act, "을", "를")} 받지 않음`, applies: true, open: true, expected: "다음에 어떻게 하는지 기록해 PM에게 확인한다" },
    { label: "다른 사람", value: `다른 ${josa(who, "이", "가")} ${past}`, applies: false, expected: `관계없는 ${whom}에게는 ${act}하지 않는다` },
  ] };
}

/** "하루 소식은 저녁 7시에 한 번에 보낸다" */
function digestAt(text: string): Situations | undefined {
  const m = text.match(/^하루 ([가-힣]+)[은는] (?:저녁|밤|오후) (\d+)시에 (?:한 번에|모아서|한꺼번에) (?:보낸다|알린다)/);
  if (!m) return undefined;
  const [, what, h] = m;
  const t = Number(h) + 12;
  if (t > 23) return undefined;
  return { axis: "정상", note: `하루 ${josa(what, "을", "를")} ${t}:00에 한 번`, ask: `급한 ${josa(what, "은", "는")} 바로 보내는지에 따라`, points: [
    { label: "여러 개", value: `하루에 3개를 적음, ${t}:00`, applies: true, expected: "한 번에 모아 보내고 3개가 모두 들어 있다" },
    { label: "보내기 전", value: `하루에 3개를 적음, ${t - 1}:59`, applies: false, expected: "아직 보내지 않는다" },
    { label: "보낸 뒤 적음", value: `${t}:30에 하나 더 적음`, applies: true, open: true, expected: "다음 날 보내는지 기록해 PM에게 확인한다" },
    { label: "없는 날", value: `${josa(what, "을", "를")} 하나도 적지 않은 날`, applies: true, open: true, expected: "빈 알림을 보내는지 기록해 PM에게 확인한다" },
  ] };
}

/** "외박한 날은 식비를 빼 준다" */
function deductAwayDay(text: string): Situations | undefined {
  const m = text.match(/^(외박|결석|결근|휴가)한 날은 ([가-힣]+)[을를] (?:빼 준다|빼고 받는다|받지 않는다)/);
  if (!m) return undefined;
  const [, away, fee] = m;
  return { axis: "경계값", note: `${away}한 날의 ${fee}`, ask: `나간 날과 돌아온 날도 하루로 치는지에 따라`, points: [
    { label: `${away} 없음`, value: `한 달 내내 ${away}하지 않음`, applies: false, expected: `${josa(fee, "이", "가")} 그대로 나온다` },
    { label: `이틀 ${away}`, value: `이틀 ${away}함`, applies: true, expected: `이틀 치 ${josa(fee, "이", "가")} 빠진다` },
    { label: "청구한 뒤", value: `이미 청구한 달에 ${away}함`, applies: true, open: true, expected: "다음 달에 빼 주는지 기록해 PM에게 확인한다" },
    { label: "달이 바뀜", value: `5월 31일부터 6월 1일까지 ${away}함`, applies: true, open: true, expected: "어느 달에서 빼는지 기록해 PM에게 확인한다" },
  ] };
}

/** "보호자가 여러 명이면 이용료를 나누어 낼 수 있다" */
function splitAmongMany(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] 여러 명이면 ([가-힣]+)[을를] (?:나누어|나눠) 낼 수 있다/);
  if (!m) return undefined;
  const [, who, fee] = m;
  return { axis: "경계값", note: `${who} 여러 명이 ${fee} 나눔`, ask: `한 사람이 내지 않으면 누구에게 다시 청구하는지에 따라`, points: [
    { label: "한 명", value: `${who} 1명, ${fee} 1,000,000원`, applies: false, expected: "1,000,000원을 모두 낸다" },
    { label: "두 명이 반씩", value: `${who} 2명, ${fee} 1,000,000원`, applies: true, expected: "두 사람이 낸 돈을 더하면 1,000,000원이다" },
    { label: "나누어떨어지지 않음", value: `${who} 3명, ${fee} 1,000,000원을 똑같이 나눔`, applies: true, expected: "더한 돈이 1,000,000원이고 1원도 모자라거나 남지 않는다" },
    { label: "한 사람만 냄", value: `${who} 2명 가운데 1명만 냄`, applies: true, expected: "덜 낸 것으로 보이고 남은 돈이 맞다" },
  ] };
}

/** "대표 보호자는 한 명이고 바꾸려면 지금 대표가 동의해야 한다" */
function oneLeadConsent(text: string): Situations | undefined {
  const m = text.match(/^(대표 [가-힣]+|대표|방장|관리자)[은는] 한 명이고,? 바꾸려면 지금 ([가-힣]+)[이가] 동의해야 한다/);
  if (!m) return undefined;
  const [, what, now] = m;
  return { axis: "정상", note: `${josa(what, "은", "는")} 한 명, 바꿀 때 동의`, ask: `지금 ${josa(now, "과", "와")} 연락이 닿지 않으면 어떻게 바꾸는지에 따라`, points: [
    { label: "동의함", value: `다른 사람이 요청, 지금 ${josa(now, "이", "가")} 동의함`, applies: true, expected: `${josa(what, "이", "가")} 새 사람으로 바뀌고 한 명뿐이다` },
    { label: "거절함", value: `다른 사람이 요청, 지금 ${josa(now, "이", "가")} 거절함`, applies: false, expected: `${josa(what, "이", "가")} 바뀌지 않는다` },
    { label: "아직 답 없음", value: `다른 사람이 요청, 지금 ${josa(now, "이", "가")} 답하지 않음`, applies: false, expected: `${josa(what, "이", "가")} 바뀌지 않는다` },
    { label: "둘이 요청", value: `두 사람이 함께 요청, 지금 ${josa(now, "이", "가")} 둘 다 동의함`, applies: true, expected: `${josa(what, "이", "가")} 두 명이 되지 않는다` },
  ] };
}

/** "외출은 대표 보호자가 신청하고 시설이 승인해야 한다" */
function applyThenApprove(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] ([가-힣 ]+?)[이가] 신청하고,? ([가-힣]+)[이가] (승인|허락)해야 (?:한다|할 수 있다)/);
  if (!m) return undefined;
  const [, what, asker, boss, ok] = m;
  return { axis: "정상", note: `${josa(asker, "이", "가")} 신청하고 ${josa(boss, "이", "가")} ${ok}`, ask: `승인한 뒤에 시각을 바꾸면 다시 ${josa(ok, "을", "를")} 받는지에 따라`, points: [
    { label: `${ok}함`, value: `${asker} 신청, ${boss} ${ok}`, applies: true, expected: `${josa(what, "을", "를")} 할 수 있다` },
    { label: `${ok} 전`, value: `${asker} 신청, ${josa(boss, "이", "가")} 아직 ${ok}하지 않음`, applies: false, expected: `${josa(what, "을", "를")} 할 수 없다` },
    { label: "거절함", value: `${asker} 신청, ${josa(boss, "이", "가")} 거절함`, applies: false, expected: `${josa(what, "을", "를")} 할 수 없고 신청한 사람이 알 수 있다` },
    { label: "다른 사람이 신청", value: `${josa(asker, "이", "가")} 아닌 사람이 신청`, applies: false, expected: "신청되지 않는다" },
  ] };
}

/** "리프트권을 산 날이 아니면 쓸 수 없다" */
function onlyBoughtDay(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[을를] (산|발급받은|받은) 날이 아니면 (?:쓸|사용할) 수 없다/);
  if (!m) return undefined;
  const [, what, how] = m;
  return { axis: "경계값", note: `${josa(what, "은", "는")} ${how} 날만`, ask: `미리 ${how} 표는 쓸 날을 따로 고르는지에 따라`, points: [
    { label: `${how} 날`, value: `5월 20일에 ${how} ${josa(what, "을", "를")} 5월 20일에 씀`, applies: true, expected: "쓸 수 있다" },
    { label: "다음 날", value: `5월 20일에 ${how} ${josa(what, "을", "를")} 5월 21일에 씀`, applies: false, expected: "쓸 수 없다" },
    { label: "자정을 넘김", value: `5월 20일에 ${how} ${josa(what, "을", "를")} 5월 21일 00:01에 씀`, applies: true, open: true, expected: "밤늦게까지 여는 날 쓸 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "리프트권을 잃어버리면 한 번 다시 발급한다" */
function reissueTimes(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[을를] 잃어버리면 (한|두) 번(?:만)? 다시 발급(?:한다|해 준다)/);
  if (!m) return undefined;
  const [, what, num] = m;
  const n = num === "한" ? 1 : 2;
  return { axis: "경계값", note: `${what} 다시 발급 ${n}번`, ask: `본인이 산 것인지 무엇으로 확인하는지에 따라`, points: [
    { label: `${n}번째`, value: `${josa(what, "을", "를")} ${n}번째 잃어버림`, applies: true, expected: "다시 발급된다" },
    { label: `${n + 1}번째`, value: `${josa(what, "을", "를")} ${n + 1}번째 잃어버림`, applies: false, expected: "다시 발급되지 않는다" },
    { label: "잃어버린 것", value: `다시 발급한 뒤 잃어버렸던 ${josa(what, "을", "를")} 씀`, applies: false, expected: "쓸 수 없다" },
    { label: "산 적 없음", value: `${josa(what, "을", "를")} 산 적이 없는 사람이 요청`, applies: false, expected: "다시 발급되지 않는다" },
  ] };
}

/** "상급 코스에 들어가면 경고가 뜬다" */
function warnOnEnter(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)에 들어가면 (경고|주의|안내)[이가] (?:뜬다|나온다|표시된다)/);
  if (!m) return undefined;
  const [, where, sign] = m;
  return { axis: "정상", note: `${where}에 들어가면 ${sign}`, ask: `${josa(sign, "을", "를")} 확인해야 계속할 수 있는지에 따라`, points: [
    { label: "들어감", value: `${where}에 들어감`, applies: true, expected: `${josa(sign, "이", "가")} 뜬다` },
    { label: "다른 곳", value: `${josa(where, "이", "가")} 아닌 곳에 들어감`, applies: false, expected: `${josa(sign, "이", "가")} 뜨지 않는다` },
    { label: "경계를 오감", value: `${where} 경계를 1분에 세 번 드나듦`, applies: true, open: true, expected: "몇 번 뜨는지 기록해 PM에게 확인한다" },
    { label: "화면이 꺼짐", value: `휴대폰 화면을 끄고 ${where}에 들어감`, applies: true, open: true, expected: "소리나 진동으로 알 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "슬로프마다 열림과 닫힘을 보여 준다" */
function eachOpenClosed(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)마다 (열림|켜짐|사용 중)(?:과|와|,) ?(닫힘|꺼짐|비어 있음)[을를] (?:보여 준다|표시한다)/);
  if (!m) return undefined;
  const [, what, on, off] = m;
  return { axis: "정상", note: `${what}마다 ${on}·${off}`, ask: `바뀐 뒤 몇 분 안에 화면에 보여야 하는지에 따라`, points: [
    { label: `${on}`, value: `${on} 상태인 ${what}`, applies: true, expected: `"${on}"으로 보인다` },
    { label: `${off}`, value: `${off} 상태인 ${what}`, applies: true, expected: `"${off}"으로 보인다` },
    { label: "보는 중에 바뀜", value: `화면을 보는 동안 ${josa(what, "이", "가")} ${on}에서 ${off}으로 바뀜`, applies: true, expected: `"${off}"으로 바뀐다` },
    { label: "정보를 못 받음", value: `${josa(what, "과", "와")} 연결이 끊김`, applies: true, open: true, expected: "예전 상태를 지금 상태처럼 보여 주지 않는지 기록해 PM에게 확인한다" },
    { label: "색만으로 구별", value: "화면을 흑백으로 봄", applies: true, expected: `글자나 모양으로도 ${on}과 ${off}을 구별할 수 있다` },
  ] };
}

/** "눈이 오면 슬로프 정보를 10분마다 새로 고친다" */
function refreshWhile(text: string): Situations | undefined {
  const m = text.match(/^(눈|비)[이가] 오면 ([가-힣 ]+?)[을를] (\d+)분마다 (?:새로 고친다|갱신한다)/);
  if (!m) return undefined;
  const [, sky, what, num] = m;
  const n = Number(num);
  return { axis: "경계값", note: `${josa(sky, "이", "가")} 오면 ${n}분마다`, ask: `${josa(sky, "이", "가")} 오지 않을 때는 얼마마다 고치는지에 따라`, points: [
    { label: `${n - 1}분 뒤`, value: `${josa(sky, "이", "가")} 옴, 고친 지 ${n - 1}분`, applies: false, expected: "아직 고치지 않는다" },
    { label: `${n}분 뒤`, value: `${josa(sky, "이", "가")} 옴, 고친 지 ${n}분`, applies: true, expected: `${josa(what, "이", "가")} 새로 고쳐진다` },
    { label: `${josa(sky, "이", "가")} 그침`, value: `${josa(sky, "이", "가")} 그친 뒤 ${n}분`, applies: true, open: true, expected: "계속 고치는지 기록해 PM에게 확인한다" },
    { label: "인터넷이 끊김", value: `${josa(sky, "이", "가")} 옴, 인터넷이 끊겨 고치지 못함`, applies: true, open: true, expected: "오래된 정보인 것을 알 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "키와 몸무게를 적으면 스키 길이를 추천한다" */
function suggestFromBody(text: string): Situations | undefined {
  const m = text.match(/^키와 몸무게를 (?:적으면|입력하면|넣으면) ([가-힣 ]+?)[을를] (?:추천한다|알려 준다|골라 준다)/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "경계값", note: `키와 몸무게로 ${what} 추천`, ask: `키와 몸무게가 어느 범위일 때 추천하는지에 따라`, points: [
    { label: "둘 다 적음", value: "키 170cm, 몸무게 65kg", applies: true, expected: `${josa(what, "을", "를")} 추천한다` },
    { label: "하나만 적음", value: "키 170cm, 몸무게 빈칸", applies: false, expected: `추천하지 않고 무엇을 더 적어야 하는지 알 수 있다` },
    { label: "말이 안 되는 값", value: "키 0cm, 몸무게 65kg", applies: false, expected: "추천하지 않고 잘못 적은 것을 알 수 있다" },
    { label: "단위를 헷갈림", value: "키 1.7, 몸무게 65", applies: true, open: true, expected: "1.7cm로 계산하지 않는지 기록해 PM에게 확인한다" },
    { label: "고친 뒤", value: "키를 170cm에서 180cm로 고침", applies: true, expected: "고친 키로 다시 추천한다" },
  ] };
}

/** "장비를 늦게 반납하면 1시간마다 5,000원을 받는다" */
function lateFeeAnHour(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[을를] 늦게 반납하면 (?:1|한) ?시간마다 ([\d,]+)원을 (?:받는다|더 받는다|낸다)/);
  if (!m) return undefined;
  const [, what, won] = m;
  const fee = Number(won.replace(/,/g, ""));
  const s = (x: number) => x.toLocaleString("en-US");
  return { axis: "경계값", note: `${josa(what, "을", "를")} 늦게 반납하면 1시간마다 ${s(fee)}원`, ask: `가장 많이 얼마까지 받는지에 따라`, points: [
    { label: "제시간", value: `18:00까지인 ${josa(what, "을", "를")} 18:00에 반납`, applies: false, expected: "더 받지 않는다" },
    { label: "1시간 늦음", value: `18:00까지인 ${josa(what, "을", "를")} 19:00에 반납`, applies: true, expected: `${s(fee)}원을 더 받는다` },
    { label: "3시간 늦음", value: `18:00까지인 ${josa(what, "을", "를")} 21:00에 반납`, applies: true, expected: `${s(fee * 3)}원을 더 받는다` },
    { label: "10분 늦음", value: `18:00까지인 ${josa(what, "을", "를")} 18:10에 반납`, applies: true, open: true, expected: "더 받는지 기록해 PM에게 확인한다" },
  ] };
}

/** "부츠가 맞지 않으면 한 번 무료로 바꿔 준다" */
function freeSwapTimes(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] 맞지 않으면 (한|두) 번(?:은|만)? 무료로 (?:바꿔 준다|교환해 준다)/);
  if (!m) return undefined;
  const [, what, num] = m;
  const n = num === "한" ? 1 : 2;
  return { axis: "경계값", note: `맞지 않는 ${what} 무료로 ${n}번`, ask: `${n + 1}번째부터 얼마를 받는지에 따라`, points: [
    { label: `${n}번째`, value: `${josa(what, "을", "를")} ${n}번째 바꿈`, applies: true, expected: "무료로 바꿔 준다" },
    { label: `${n + 1}번째`, value: `${josa(what, "을", "를")} ${n + 1}번째 바꿈`, applies: false, expected: "무료가 아니다" },
    { label: "맞는 것이 없음", value: `바꿔 줄 크기의 ${josa(what, "이", "가")} 남아 있지 않음`, applies: true, open: true, expected: "어떻게 하는지 기록해 PM에게 확인한다" },
    { label: "망가뜨림", value: `쓰다가 망가뜨린 ${josa(what, "을", "를")} 바꿔 달라고 함`, applies: false, open: true, expected: "무료인지 기록해 PM에게 확인한다" },
  ] };
}

/** "헬멧은 어린이에게 무료로 빌려준다" */
function freeLendTo(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (어린이|아이|학생|노인|장애인)에게 무료로 빌려(?:준다| 준다)/);
  if (!m) return undefined;
  const [, what, who] = m;
  return { axis: "정상", note: `${who}에게 ${what} 무료`, ask: `${josa(who, "을", "를")} 몇 살까지로 보고 무엇으로 확인하는지에 따라`, points: [
    { label: `${who}`, value: `${josa(who, "이", "가")} ${josa(what, "을", "를")} 빌림`, applies: true, expected: "무료로 빌린다" },
    { label: `${who} 아님`, value: `${josa(who, "이", "가")} 아닌 사람이 ${josa(what, "을", "를")} 빌림`, applies: false, expected: "무료가 아니다" },
    { label: "함께 빌림", value: `${who} 1명과 아닌 사람 1명이 ${josa(what, "을", "를")} 하나씩 빌림`, applies: true, expected: `${who} 것만 무료다` },
    { label: "돌려주지 않음", value: `무료로 빌린 ${josa(what, "을", "를")} 돌려주지 않음`, applies: true, open: true, expected: "돈을 받는지 기록해 PM에게 확인한다" },
  ] };
}

/** "강습은 최소 세 명이 모여야 열린다" */
function minPeopleToOpen(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (?:최소 )?(두|세|네|다섯|열|\d+) ?명(?:이|은)? (?:모여야|있어야) (?:열린다|시작한다|진행한다)/);
  if (!m) return undefined;
  const [, what, num] = m;
  const n = ({ 두: 2, 세: 3, 네: 4, 다섯: 5, 열: 10 } as Record<string, number>)[num] ?? Number(num);
  return { axis: "경계값", note: `${josa(what, "은", "는")} ${n}명부터`, ask: `언제까지 모여야 하고, 모자라면 언제 알리는지에 따라`, points: [
    { label: `${n - 1}명`, value: `${what} 신청 ${n - 1}명`, applies: false, expected: "열리지 않는다" },
    { label: `${n}명`, value: `${what} 신청 ${n}명`, applies: true, expected: "열린다" },
    { label: "모인 뒤 빠짐", value: `${n}명이 모인 뒤 1명이 취소`, applies: true, open: true, expected: "그대로 여는지 기록해 PM에게 확인한다" },
    { label: "낸 돈", value: `돈을 냈는데 ${n - 1}명뿐이라 열리지 않음`, applies: true, open: true, expected: "돌려주는지 기록해 PM에게 확인한다" },
  ] };
}

/** "강사가 아프면 다른 강사로 바꾸고 미리 알린다" */
function replaceIfSick(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] (?:아프면|못 오면|빠지면) 다른 ([가-힣]+?)(?:으로|로) 바꾸고,? (?:미리 )?알린다/);
  if (!m || m[1] !== m[2]) return undefined;
  const [, who] = m;
  return { axis: "정상", note: `${who} 대신`, ask: `바뀐 ${josa(who, "을", "를")} 원하지 않으면 취소하고 돌려받을 수 있는지에 따라`, points: [
    { label: "바꿀 사람이 있음", value: `${josa(who, "이", "가")} 아픔, 대신할 ${josa(who, "이", "가")} 있음`, applies: true, expected: `다른 ${who} 이름으로 바뀌고 신청한 사람에게 알린다` },
    { label: "바꿀 사람이 없음", value: `${josa(who, "이", "가")} 아픔, 대신할 ${josa(who, "이", "가")} 없음`, applies: true, open: true, expected: "어떻게 하는지 기록해 PM에게 확인한다" },
    { label: "시작 직전", value: `시작하기 10분 전에 ${josa(who, "이", "가")} 아픔`, applies: true, open: true, expected: "이미 온 사람이 알 수 있는지 기록해 PM에게 확인한다" },
    { label: "관계없는 사람", value: `다른 ${who}에게 신청한 사람`, applies: false, expected: "알림이 가지 않는다" },
  ] };
}

/** "다친 사람이 구조를 부르면 위치가 구조대에 전달된다" */
function sosWithPlace(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[이가] 구조를 (?:부르면|요청하면) 위치가 ([가-힣]+)에 (?:전달된다|전해진다|간다)/);
  if (!m) return undefined;
  const [, who, team] = m;
  return { axis: "정상", note: `${josa(who, "이", "가")} 구조를 부름`, ask: `${josa(team, "이", "가")} 받지 못하면 어디로 다시 알리는지에 따라`, points: [
    { label: "부름", value: `${josa(who, "이", "가")} 구조를 부름`, applies: true, expected: `부른 곳의 위치가 ${team}에 전달된다` },
    { label: "움직임", value: "부른 뒤 100m 떨어진 곳으로 옮겨짐", applies: true, open: true, expected: `새 위치가 ${team}에 가는지 기록해 PM에게 확인한다` },
    { label: "신호가 약함", value: "인터넷이 끊긴 곳에서 부름", applies: true, open: true, expected: "전달되지 않은 것을 부른 사람이 알 수 있는지 기록해 PM에게 확인한다" },
    { label: "위치를 끔", value: "위치 기능을 끄고 부름", applies: true, open: true, expected: "그래도 부를 수 있는지 기록해 PM에게 확인한다" },
    { label: "잘못 누름", value: "부르고 바로 취소함", applies: false, open: true, expected: "취소한 것이 전해지는지 기록해 PM에게 확인한다" },
  ] };
}

/** "예식은 하루에 홀마다 다섯 번까지 받는다" */
function perPlaceADay(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] 하루에 ([가-힣]+)마다 (한|두|세|네|다섯|여섯|\d+) ?(번|건|팀)까지(?:만)? (?:받는다|할 수 있다|예약할 수 있다)/);
  if (!m) return undefined;
  const [, what, place, num, unit] = m;
  const n = ({ 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6 } as Record<string, number>)[num] ?? Number(num);
  return { axis: "경계값", note: `하루에 ${place}마다 ${n}${unit}`, ask: `모두 찬 날에 빈자리를 기다릴 수 있는지에 따라`, points: [
    { label: `${n}${unit}째`, value: `같은 날 같은 ${place}에 ${n}${unit}째 ${what}`, applies: true, expected: "받는다" },
    { label: `${n + 1}${unit}째`, value: `같은 날 같은 ${place}에 ${n + 1}${unit}째 ${what}`, applies: false, expected: "받지 않는다" },
    { label: `다른 ${place}`, value: `${josa(place, "이", "가")} 하나 다 찬 날, 다른 ${place}`, applies: true, expected: "받는다" },
    { label: "취소한 뒤", value: `${n}${unit}이 찬 날 하나를 취소하고 다시 예약`, applies: true, expected: "받는다" },
    { label: "동시에", value: `${n - 1}${unit}이 찬 날 두 사람이 동시에 예약`, applies: true, expected: "한 사람만 예약된다" },
  ] };
}

/** "예식 사이에는 30분을 비워 둔다" */
function keepGap(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+) 사이에는? (\d+)(분|시간)[을를]? (?:비워 둔다|비운다|띄운다|둔다)/);
  if (!m) return undefined;
  const [, what, num, unit] = m;
  const n = Number(num) * (unit === "시간" ? 60 : 1);
  const at = (min: number) => `${String(13 + Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
  return { axis: "경계값", note: `${what} 사이 ${num}${unit}`, ask: `앞 ${josa(what, "이", "가")} 늦게 끝나면 뒤 시간을 미루는지에 따라`, points: [
    { label: `${n - 1}분 뒤`, value: `13:00에 끝나는 ${what} 뒤에 ${at(n - 1)} 시작`, applies: false, expected: "예약할 수 없다" },
    { label: `${n}분 뒤`, value: `13:00에 끝나는 ${what} 뒤에 ${at(n)} 시작`, applies: true, expected: "예약할 수 있다" },
    { label: "앞에 넣음", value: `${at(n)}에 시작하는 ${what} 앞에 13:01에 끝나는 것을 넣음`, applies: false, expected: "예약할 수 없다" },
    { label: "사이를 취소", value: `가운데 ${josa(what, "을", "를")} 취소`, applies: true, expected: "그 시간에 같은 길이로 다시 예약할 수 있다" },
  ] };
}

/** "성수기에는 대관료가 20% 비싸다" */
function pricierIn(text: string): Situations | undefined {
  const m = text.match(/^(성수기|주말|휴일|밤)에는 ([가-힣]+)[이가] (\d+)% (?:더 )?비싸다/);
  if (!m) return undefined;
  const [, when, fee, num] = m;
  const more = (100_000 * (100 + Number(num)) / 100).toLocaleString("en-US");
  return { axis: "경계값", note: `${when} ${fee} ${num}% 비쌈`, ask: `${josa(when, "이", "가")} 언제부터 언제까지인지, 계약한 날과 쓰는 날 가운데 무엇으로 정하는지에 따라`, points: [
    { label: `${when} 아님`, value: `${josa(when, "이", "가")} 아닌 날, 원래 ${fee} 100,000원`, applies: false, expected: "100,000원이다" },
    { label: `${when}`, value: `${when}, 원래 ${fee} 100,000원`, applies: true, expected: `${more}원이다` },
    { label: "계약과 쓰는 날이 다름", value: `${josa(when, "이", "가")} 아닐 때 계약하고 ${when}에 씀`, applies: true, open: true, expected: "어느 쪽 값인지 기록해 PM에게 확인한다" },
    { label: "다른 값", value: `${when}, ${fee} 말고 함께 내는 돈`, applies: false, expected: "그대로다" },
  ] };
}

/** "보증 인원보다 적게 와도 보증 인원만큼 식대를 낸다" */
function payAtLeast(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+ ?인원)보다 적게 와도 \1만큼 ([가-힣]+)[을를] (?:낸다|받는다|계산한다)/);
  if (!m) return undefined;
  const [, base, fee] = m;
  return { axis: "경계값", note: `${fee} 최소 ${base}`, ask: `${josa(base, "을", "를")} 넘게 오면 온 만큼 모두 내는지에 따라`, points: [
    { label: "적게 옴", value: `${base} 200명, 온 사람 150명`, applies: true, expected: `200명 ${josa(fee, "을", "를")} 낸다` },
    { label: "꼭 맞음", value: `${base} 200명, 온 사람 200명`, applies: true, expected: `200명 ${josa(fee, "을", "를")} 낸다` },
    { label: "넘게 옴", value: `${base} 200명, 온 사람 201명`, applies: true, open: true, expected: "몇 명으로 계산하는지 기록해 PM에게 확인한다" },
    { label: "아무도 오지 않음", value: `${base} 200명, 온 사람 0명`, applies: true, expected: `200명 ${josa(fee, "을", "를")} 낸다` },
  ] };
}

/** "식권은 한 장으로 한 번만 쓸 수 있다" */
function oneUsePaper(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] 한 장(?:으로|에)? 한 ?번만 (?:쓸|사용할) 수 있다/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "경계값", note: `${what} 한 장에 한 번`, ask: `잘못 찍은 ${josa(what, "을", "를")} 되돌릴 수 있는지에 따라`, points: [
    { label: "처음", value: `쓰지 않은 ${what}`, applies: true, expected: "쓸 수 있다" },
    { label: "두 번째", value: `이미 쓴 ${what}`, applies: false, expected: "쓸 수 없고 이미 쓴 것임을 알 수 있다" },
    { label: "두 곳에서 동시에", value: `같은 ${josa(what, "을", "를")} 두 곳에서 동시에 찍음`, applies: true, expected: "한 곳에서만 된다" },
    { label: "사진으로 찍은 것", value: `다른 사람이 쓴 ${josa(what, "을", "를")} 찍은 사진`, applies: false, expected: "쓸 수 없다" },
    { label: "인터넷이 끊긴 곳", value: `인터넷이 끊긴 곳에서 이미 쓴 ${josa(what, "을", "를")} 찍음`, applies: true, open: true, expected: "막는지 기록해 PM에게 확인한다" },
  ] };
}

/** "초등학생은 식대를 반만 받는다" */
function halfPriceFor(text: string): Situations | undefined {
  const m = text.match(/^(초등학생|중학생|청소년|어린이|학생|노인)[은는] ([가-힣]+)[을를] (?:반만|절반만) (?:받는다|낸다)/);
  if (!m) return undefined;
  const [, who, fee] = m;
  return { axis: "경계값", note: `${who} ${fee} 반`, ask: `${josa(who, "을", "를")} 무엇으로 확인하고, 더 어린 아이는 얼마인지에 따라`, points: [
    { label: `${who}`, value: `${who} 1명, 원래 ${fee} 50,000원`, applies: true, expected: "25,000원이다" },
    { label: `${who} 아님`, value: `${josa(who, "이", "가")} 아닌 어른 1명, 원래 ${fee} 50,000원`, applies: false, expected: "50,000원이다" },
    { label: "함께", value: `어른 2명과 ${who} 1명, 원래 ${fee} 50,000원`, applies: true, expected: "125,000원이다" },
    { label: "반으로 나누어지지 않음", value: `${who} 1명, 원래 ${fee} 45,001원`, applies: true, open: true, expected: "1원을 올리는지 버리는지 기록해 PM에게 확인한다" },
  ] };
}

/** "준비할 일을 마치면 줄이 그어진다" */
function strikeDone(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]*?일)[을를] (?:마치면|끝내면|완료하면) (?:줄이 그어진다|줄을 긋는다)/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "정상", note: `마친 ${what}에 줄`, ask: `마친 것을 목록에 그대로 두는지, 아래로 내리는지에 따라`, points: [
    { label: "마침", value: `${josa(what, "을", "를")} 마침`, applies: true, expected: "줄이 그어진다" },
    { label: "마치지 않음", value: `아직 마치지 않은 ${what}`, applies: false, expected: "줄이 없다" },
    { label: "되돌림", value: `마친 ${josa(what, "을", "를")} 다시 누름`, applies: true, expected: "줄이 없어진다" },
    { label: "다시 켬", value: `${josa(what, "을", "를")} 마치고 앱을 껐다 켬`, applies: true, expected: "줄이 그대로 있다" },
  ] };
}

/** "하객이 QR 코드를 찍으면 좌석을 알려 준다" */
function scanForSeat(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] QR ?코드를 찍으면 (좌석|자리|방 번호|순서)[을를] (?:알려 준다|보여 준다)/);
  if (!m) return undefined;
  const [, who, what] = m;
  return { axis: "정상", note: `QR 코드로 ${what} 보기`, ask: `${josa(what, "이", "가")} 정해지지 않은 사람에게 무엇을 보여 주는지에 따라`, points: [
    { label: "정해진 사람", value: `${josa(what, "이", "가")} 정해진 ${josa(who, "이", "가")} 찍음`, applies: true, expected: `자기 ${josa(what, "이", "가")} 보인다` },
    { label: "바뀐 뒤", value: `${josa(what, "을", "를")} 바꾼 뒤 같은 코드를 다시 찍음`, applies: true, expected: `바뀐 ${josa(what, "이", "가")} 보인다` },
    { label: "정해지지 않은 사람", value: `${josa(what, "이", "가")} 정해지지 않은 ${josa(who, "이", "가")} 찍음`, applies: false, expected: `다른 사람의 ${josa(what, "이", "가")} 보이지 않는다` },
    { label: "다른 코드", value: "관계없는 QR 코드를 찍음", applies: false, expected: "읽을 수 없는 코드임을 알 수 있다" },
    { label: "앱이 없는 사람", value: `앱을 깔지 않은 ${josa(who, "이", "가")} 휴대폰 카메라로 찍음`, applies: true, open: true, expected: "볼 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "축하 글은 신랑과 신부가 승인해야 보인다" */
function shownIfBothApprove(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] ([가-힣]+)(?:과|와) ([가-힣]+)[이가] (?:모두 )?승인해야 (?:보인다|올라간다|공개된다)/);
  if (!m) return undefined;
  const [, what, a, b] = m;
  return { axis: "경계값", note: `${a}·${b} 승인 뒤 ${what}`, ask: `둘 가운데 한 사람만 승인해도 되는지에 따라`, points: [
    { label: "승인 전", value: `아무도 승인하지 않은 ${what}`, applies: false, expected: "다른 사람에게 보이지 않는다" },
    { label: "한 사람만", value: `${a}만 승인한 ${what}`, applies: true, open: true, expected: "보이는지 기록해 PM에게 확인한다" },
    { label: "둘 다", value: `${josa(a, "과", "와")} ${josa(b, "이", "가")} 모두 승인한 ${what}`, applies: true, expected: "보인다" },
    { label: "승인한 뒤 고침", value: `승인된 뒤 글쓴이가 고친 ${what}`, applies: true, open: true, expected: "다시 승인받아야 하는지 기록해 PM에게 확인한다" },
    { label: "쓴 사람이 봄", value: `아직 승인되지 않은 ${josa(what, "을", "를")} 쓴 사람이 봄`, applies: true, open: true, expected: "기다리는 중임을 알 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "예식이 끝나면 다음 날 사진을 받을 수 있다" */
function nextDayAfterEnd(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] 끝나면 다음 ?날(?:부터)? ([가-힣]+)[을를] (받을|볼|내려받을) 수 있다/);
  if (!m) return undefined;
  const [, what, thing, act] = m;
  return { axis: "경계값", note: `${what} 다음 날부터 ${thing}`, ask: `다음 날 몇 시부터 되고 언제까지 ${act} 수 있는지에 따라`, points: [
    { label: "당일", value: `5월 20일에 끝난 ${what}, 5월 20일 23:59`, applies: false, expected: `아직 ${josa(thing, "을", "를")} ${act} 수 없다` },
    { label: "다음 날", value: `5월 20일에 끝난 ${what}, 5월 21일`, applies: true, expected: `${josa(thing, "을", "를")} ${act} 수 있다` },
    { label: "준비가 늦음", value: `다음 날이 됐는데 ${josa(thing, "이", "가")} 아직 준비되지 않음`, applies: true, open: true, expected: "무엇이 보이는지 기록해 PM에게 확인한다" },
    { label: "관계없는 사람", value: `다른 ${what}에 온 사람`, applies: false, expected: `${josa(thing, "을", "를")} ${act} 수 없다` },
  ] };
}

/** "신고하면 농부가 이틀 안에 답해야 한다" */
function replyWithin(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)하면 ([가-힣]+)[이가] (하루|이틀|사흘|\d+일|\d+시간) (?:안에|이내에|내에) (?:답해야|답변해야|응답해야|답장해야) 한다/);
  if (!m) return undefined;
  const [, act, who, span] = m;
  const last = ({ 하루: "24시간", 이틀: "48시간", 사흘: "72시간" } as Record<string, string>)[span] ?? span;
  return { axis: "경계값", note: `${act} 뒤 ${span} 안에 답`, ask: `${josa(who, "이", "가")} 답하지 않으면 어떻게 처리하고, 쉬는 날도 세는지에 따라`, points: [
    { label: "시간 안", value: `${act}하고 ${last} 되기 1분 전에 ${josa(who, "이", "가")} 답함`, applies: true, expected: "제때 답한 것으로 남고 상대에게 답이 보인다" },
    { label: "시간을 넘김", value: `${act}하고 ${last} 1분이 지나도록 답이 없음`, applies: true, open: true, expected: "답이 늦은 것을 두 사람 모두 알 수 있는지 기록해 PM에게 확인한다" },
    { label: "늦게 답함", value: `${last}이 지난 뒤 ${josa(who, "이", "가")} 답함`, applies: true, open: true, expected: "답할 수 있는지 기록해 PM에게 확인한다" },
    { label: "취소", value: `답하기 전에 ${act}한 것을 취소`, applies: true, expected: `${who}에게 답하라고 하지 않는다` },
  ] };
}

/** "단순 변심은 환불하지 않는다" */
function noRefundFor(text: string): Situations | undefined {
  const m = text.match(/^(단순 변심|개봉한 상품|쓴 상품|주문 제작 상품|할인 상품)[은는] (환불|교환|반품)(?:하지 않는다|해 주지 않는다|되지 않는다|할 수 없다)/);
  if (!m) return undefined;
  const [, why, what] = m;
  return { axis: "경계값", note: `${josa(why, "은", "는")} ${what} 안 됨`, ask: `받기 전이라면 ${what}되는지, 신청할 때 이유를 누가 확인하는지에 따라`, points: [
    { label: `${why}`, value: `${josa(why, "으로", "로")} ${what} 신청`, applies: false, expected: `${what}되지 않고 이유를 알 수 있다` },
    { label: "상품 잘못", value: `상한 상품이라 ${what} 신청`, applies: true, expected: `${what}된다` },
    { label: "아직 받지 않음", value: `보내기 전에 ${josa(why, "으로", "로")} 취소`, applies: true, open: true, expected: "취소되는지 기록해 PM에게 확인한다" },
    { label: "이유를 바꿔 다시", value: `${josa(why, "으로", "로")} 거절된 뒤 다른 이유로 다시 신청`, applies: true, open: true, expected: "앞서 신청한 이유가 보이는지 기록해 PM에게 확인한다" },
  ] };
}

/** "다 팔리면 "품절"로 바뀐다" */
function soldOutTag(text: string): Situations | undefined {
  const m = text.match(/^다 팔리면 "([^"]+)"(?:으로|로) (?:바뀐다|표시된다|보인다)/);
  if (!m) return undefined;
  const [, tag] = m;
  return { axis: "경계값", note: `다 팔리면 "${tag}"`, points: [
    { label: "하나 남음", value: "남은 수량 1개", applies: false, expected: `"${tag}"로 보이지 않고 살 수 있다` },
    { label: "다 팔림", value: "남은 1개를 삼", applies: true, expected: `"${tag}"로 바뀌고 살 수 없다` },
    { label: "마지막 하나를 동시에", value: "남은 수량 1개, 두 사람이 동시에 삼", applies: true, expected: `한 사람만 사고, 다른 사람은 "${tag}"임을 알 수 있다` },
    { label: "취소로 다시 생김", value: `"${tag}"이 된 뒤 한 사람이 주문을 취소`, applies: true, open: true, expected: "다시 살 수 있는지 기록해 PM에게 확인한다" },
    { label: "화면을 연 채", value: `상품 화면을 연 사이에 다 팔린 뒤 사기를 누름`, applies: true, expected: `살 수 없고 "${tag}"임을 알 수 있다` },
  ] };
}

/** "못난이 농산물은 30% 싸게 판다" */
function cheaperKind(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (\d+)% (?:싸게|할인해) (?:판다|팔린다)/);
  if (!m) return undefined;
  const [, what, num] = m;
  const s = (x: number) => x.toLocaleString("en-US");
  const rest = 100 - Number(num);
  return { axis: "경계값", note: `${what} ${num}% 싸게`, ask: `쿠폰과 함께 쓸 수 있는지, 1원 아래를 올리는지 버리는지에 따라`, points: [
    { label: `${what}`, value: `${what}, 원래 값 10,000원`, applies: true, expected: `${s(100 * rest)}원이다` },
    { label: "다른 상품", value: `${josa(what, "이", "가")} 아닌 상품, 원래 값 10,000원`, applies: false, expected: "10,000원이다" },
    { label: "여러 개", value: `${what} 3개, 원래 값 하나에 10,000원`, applies: true, expected: `${s(300 * rest)}원이다` },
    { label: "나누어지지 않는 값", value: `${what}, 원래 값 9,999원`, applies: true, open: true, expected: `${(9999 * rest / 100).toFixed(2)}원을 어떻게 맞추는지 기록해 PM에게 확인한다` },
  ] };
}

/** "산지가 다르면 배송비를 따로 받는다" */
function feePerOrigin(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] 다르면 (배송비|배달비)[을를] 따로 (?:받는다|낸다|계산한다)/);
  if (!m) return undefined;
  const [, where, fee] = m;
  return { axis: "경계값", note: `${where}마다 ${fee}`, ask: `한 곳만 취소하면 ${fee}를 얼마나 돌려주는지에 따라`, points: [
    { label: `같은 ${where}`, value: `${josa(where, "이", "가")} 같은 상품 2개, ${fee} 3,000원`, applies: true, expected: `${fee} 3,000원을 한 번 낸다` },
    { label: `다른 ${where}`, value: `${josa(where, "이", "가")} 다른 상품 2개, ${fee} 하나에 3,000원`, applies: true, expected: `${fee} 6,000원을 내고, 나눠 보내는 것을 결제 전에 알 수 있다` },
    { label: "섞임", value: `한 ${where} 상품 2개와 다른 ${where} 상품 1개, ${fee} 하나에 3,000원`, applies: true, expected: `${fee} 6,000원을 낸다` },
    { label: "담은 뒤 뺌", value: `${josa(where, "이", "가")} 다른 상품 2개를 담고 하나를 뺌`, applies: true, expected: `${fee} 3,000원으로 바뀐다` },
  ] };
}

/** "결제가 안 되면 하루 뒤에 다시 한다" */
function payAgainLater(text: string): Situations | undefined {
  const m = text.match(/^결제가 안 되면 (하루|이틀|\d+시간|\d+일) 뒤에 다시 (?:한다|시도한다|결제한다)/);
  if (!m) return undefined;
  const [, span] = m;
  return { axis: "경계값", note: `결제가 안 되면 ${span} 뒤 다시`, ask: `그사이 주문을 어떻게 보여 주고, 사는 사람에게 알리는지에 따라`, points: [
    { label: "다시 해서 됨", value: `처음에 잔액이 모자랐다가 ${span} 안에 채움`, applies: true, expected: `${span} 뒤 한 번만 결제된다` },
    { label: "그사이 직접 결제", value: `${josa(span, "이", "가")} 되기 전에 사는 사람이 직접 결제`, applies: true, expected: "또 결제되지 않는다" },
    { label: "그사이 취소", value: `${josa(span, "이", "가")} 되기 전에 주문을 취소`, applies: true, expected: "다시 결제하지 않는다" },
    { label: "처음부터 됨", value: "처음에 결제됨", applies: false, expected: "다시 결제하지 않는다" },
  ] };
}

/** "후기를 쓰면 다음 주문에서 1,000원을 깎아 준다" */
function discountForReview(text: string): Situations | undefined {
  const m = text.match(/^(후기|리뷰)를 (?:쓰면|남기면) 다음 (주문|구매|예약)에서 ([\d,]+)원을 (?:깎아 준다|할인한다|할인해 준다)/);
  if (!m) return undefined;
  const [, what, act, won] = m;
  return { axis: "경계값", note: `${what} 쓰면 다음 ${act} ${won}원`, ask: `언제까지 쓸 수 있고, ${what} 여러 개면 합쳐지는지에 따라`, points: [
    { label: `다음 ${act}`, value: `${what}를 쓴 뒤 첫 ${act}`, applies: true, expected: `${won}원을 깎는다` },
    { label: `그다음 ${act}`, value: `${what} 하나를 쓴 뒤 두 번째 ${act}`, applies: false, expected: "깎지 않는다" },
    { label: `${what}를 지움`, value: `${what}를 쓰고 바로 지운 뒤 ${act}`, applies: true, open: true, expected: "깎아 주는지 기록해 PM에게 확인한다" },
    { label: "값이 더 작음", value: `${won}원보다 싼 것을 ${act}`, applies: true, expected: "0원 아래로 내려가지 않는다" },
    { label: `${act} 취소`, value: `깎아 준 ${josa(act, "을", "를")} 취소`, applies: true, open: true, expected: "다시 쓸 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "판매 수수료는 5%다" */
function feeRateOf(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+ )?수수료는 (?:판매 금액의 )?(\d+(?:\.\d+)?)%(?:이다|다|를 받는다)/);
  if (!m) return undefined;
  const [, kind = "", num] = m;
  const s = (x: number) => x.toLocaleString("en-US");
  const of = (won: number) => Math.round(won * Number(num)) / 100;
  return { axis: "경계값", note: `${kind}수수료 ${num}%`, ask: `배송비와 할인받은 금액에도 수수료를 받는지에 따라`, points: [
    { label: "보통 금액", value: "판매 금액 10,000원", applies: true, expected: `수수료는 ${s(of(10000))}원, 받을 돈은 ${s(10000 - of(10000))}원이다` },
    { label: "나누어지지 않는 금액", value: "판매 금액 9,990원", applies: true, open: true, expected: `${s(of(9990))}원을 어떻게 맞추는지 기록해 PM에게 확인한다` },
    { label: "환불", value: "팔린 10,000원을 모두 환불", applies: true, open: true, expected: "수수료를 돌려주는지 기록해 PM에게 확인한다" },
    { label: "배송비", value: "판매 금액 10,000원, 배송비 3,000원", applies: true, open: true, expected: "배송비에도 붙는지 기록해 PM에게 확인한다" },
  ] };
}

/** "농부가 쉬는 날을 정하면 그날은 주문을 받지 않는다" */
function noOrderOnRest(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] 쉬는 날을 정하면 (?:그날|그날에는|그 날)[은는]? ?(주문|예약)[을를] 받지 않는다/);
  if (!m) return undefined;
  const [, who, act] = m;
  return { axis: "경계값", note: `${who} 쉬는 날`, ask: `쉬는 날에 ${act}만 막는지, 보내는 것도 쉬는지에 따라`, points: [
    { label: "쉬는 날", value: `쉬는 날로 정한 5월 20일에 ${act}`, applies: false, expected: "받지 않고 쉬는 날임을 알 수 있다" },
    { label: "앞뒤 날", value: `5월 19일과 21일에 ${act}`, applies: true, expected: "받는다" },
    { label: `이미 받은 ${act}`, value: `${josa(act, "이", "가")} 있는 날을 쉬는 날로 정함`, applies: true, open: true, expected: `받은 ${josa(act, "을", "를")} 어떻게 하는지 기록해 PM에게 확인한다` },
    { label: `다른 ${who}`, value: `같은 날 쉬지 않는 ${who}에게 ${act}`, applies: true, expected: "받는다" },
    { label: "쉬는 날을 지움", value: "정한 쉬는 날을 지움", applies: true, expected: "다시 받는다" },
  ] };
}

/** "점수는 0점부터 100점까지 나온다" */
function comesOutBetween(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (\d+)(점|%|단계|등급)부터 (\d+)\3까지 (?:나온다|표시된다|보인다)/);
  if (!m) return undefined;
  const [, what, from, unit, to] = m;
  return { axis: "경계값", note: `${what} ${from}${unit}~${to}${unit}`, ask: `${from}${unit}과 ${to}${unit}은 각각 어떤 때 나오는지에 따라`, points: [
    { label: "가장 낮게", value: `${josa(what, "이", "가")} 가장 낮게 나올 상황`, applies: true, expected: `${from}${unit} 아래로 내려가지 않는다` },
    { label: "가장 높게", value: `${josa(what, "이", "가")} 가장 높게 나올 상황`, applies: true, expected: `${to}${unit}을 넘지 않는다` },
    { label: "소수점", value: `${josa(what, "이", "가")} 나누어떨어지지 않는 상황`, applies: true, open: true, expected: "소수점을 어떻게 보여 주는지 기록해 PM에게 확인한다" },
    { label: "나오지 않음", value: `${josa(what, "을", "를")} 매길 수 없는 상황`, applies: true, open: true, expected: `${from}${unit}으로 보이는지, 비워 두는지 기록해 PM에게 확인한다` },
  ] };
}

/** "100점이 나오면 한 곡을 더 준다" */
function bonusAtScore(text: string): Situations | undefined {
  const m = text.match(/^(\d+)점이 나오면 (한|두) (곡|판|번|잔)[을를]? 더 (?:준다|할 수 있다)/);
  if (!m) return undefined;
  const [, score, num, unit] = m;
  const n = Number(score);
  return { axis: "경계값", note: `${n}점이면 ${num} ${unit} 더`, ask: `더 받은 ${unit}에서 또 ${n}점이 나와도 주는지에 따라`, points: [
    { label: `${n - 1}점`, value: `${n - 1}점`, applies: false, expected: "더 주지 않는다" },
    { label: `${n}점`, value: `${n}점`, applies: true, expected: `남은 ${unit} 수가 ${num === "한" ? 1 : 2} 늘어난다` },
    { label: `마지막 ${unit}`, value: `마지막 ${unit}에서 ${n}점`, applies: true, expected: "끝나지 않고 이어서 할 수 있다" },
    { label: "다 부르지 않음", value: `중간에 끄고 ${n}점`, applies: true, open: true, expected: "주는지 기록해 PM에게 확인한다" },
  ] };
}

/** "1,000원에 세 곡을 부를 수 있다" */
function countForMoney(text: string): Situations | undefined {
  const m = text.match(/^([\d,]+)원에 (한|두|세|네|다섯|\d+) ?(곡|판|번|잔|장)[을를]? (?:부를|할|뽑을|마실|쓸|찍을) 수 있다/);
  if (!m) return undefined;
  const [, won, num, unit] = m;
  const n = ({ 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5 } as Record<string, number>)[num] ?? Number(num);
  const fee = Number(won.replace(/,/g, ""));
  const s = (x: number) => x.toLocaleString("en-US");
  return { axis: "경계값", note: `${s(fee)}원에 ${n}${unit}`, ask: `${s(fee)}원보다 적게 넣은 돈은 모아 두는지, 돌려주는지에 따라`, points: [
    { label: `${s(fee)}원`, value: `${s(fee)}원을 넣음`, applies: true, expected: `${n}${unit}이 생긴다` },
    { label: `${s(fee * 2)}원`, value: `${s(fee * 2)}원을 한 번에 넣음`, applies: true, expected: `${n * 2}${unit}이 생긴다` },
    { label: `${s(fee / 2)}원`, value: `${s(fee / 2)}원만 넣음`, applies: false, expected: `아직 ${unit}이 생기지 않고 얼마를 더 넣어야 하는지 알 수 있다` },
    { label: "하다가 더 넣음", value: `1${unit} 남았을 때 ${s(fee)}원을 더 넣음`, applies: true, expected: `남은 것에 더해 ${n + 1}${unit}이 된다` },
  ] };
}

/** "남은 곡은 다음에 와서 쓸 수 있다" */
function leftForNext(text: string): Situations | undefined {
  const m = text.match(/^남은 (곡|시간|횟수|잔|장)[은는] 다음에 (?:와서 )?(?:쓸|이어서 쓸|이용할) 수 있다/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "경계값", note: `남은 ${what} 다음에`, ask: `언제까지 쓸 수 있고, 로그인하지 않은 사람은 어떻게 하는지에 따라`, points: [
    { label: "다음 날", value: `남은 ${josa(what, "이", "가")} 있는 채 나갔다가 다음 날 옴`, applies: true, expected: `남은 ${josa(what, "이", "가")} 그대로다` },
    { label: "다른 지점", value: `남은 ${josa(what, "이", "가")} 있는 채 다른 지점에 감`, applies: true, open: true, expected: "쓸 수 있는지 기록해 PM에게 확인한다" },
    { label: `남은 ${what} 없음`, value: `${josa(what, "을", "를")} 다 쓰고 다시 옴`, applies: false, expected: `남은 ${josa(what, "이", "가")} 없다고 보인다` },
    { label: "다음 사람", value: `남긴 채 나간 자리에 다른 사람이 들어감`, applies: false, expected: `다른 사람은 남은 ${josa(what, "을", "를")} 쓸 수 없다` },
  ] };
}

/** "방에 사람이 없으면 10분 뒤 불이 꺼진다" */
function offWhenEmpty(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)에 사람이 없으면 (\d+)(분|초) 뒤(?:에)? ([가-힣 ]+?)[이가] 꺼진다/);
  if (!m) return undefined;
  const [, place, num, unit, what] = m;
  const n = Number(num);
  return { axis: "경계값", note: `${place}에 사람이 없고 ${n}${unit}`, ask: `사람이 있는지를 무엇으로 아는지에 따라`, points: [
    { label: `${n - 1}${unit}`, value: `모두 나간 지 ${n - 1}${unit}`, applies: false, expected: `${josa(what, "이", "가")} 켜져 있다` },
    { label: `${n}${unit}`, value: `모두 나간 지 ${n}${unit}`, applies: true, expected: `${josa(what, "이", "가")} 꺼진다` },
    { label: "그사이 들어옴", value: `나간 지 ${n - 1}${unit}에 한 사람이 들어옴`, applies: false, expected: `${josa(what, "이", "가")} 꺼지지 않고 ${n}${unit}을 처음부터 다시 센다` },
    { label: "가만히 있음", value: `사람이 ${n + 1}${unit} 동안 움직이지 않음`, applies: true, open: true, expected: `${josa(what, "이", "가")} 꺼지는지 기록해 PM에게 확인한다` },
  ] };
}

/** "예약한 노래는 순서를 바꿀 수 있다" */
function moveQueued(text: string): Situations | undefined {
  const m = text.match(/^예약한 ([가-힣]+)[은는] 순서를 바꿀 수 있다/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "정상", note: `예약한 ${what} 순서`, ask: `다른 사람이 예약한 것도 바꿀 수 있는지에 따라`, points: [
    { label: "맨 뒤를 맨 앞으로", value: `${what} 3개를 예약하고 셋째를 맨 앞으로`, applies: true, expected: "셋째가 다음에 나오고 나머지는 한 칸씩 밀린다" },
    { label: "나오는 중인 것", value: `지금 나오는 ${josa(what, "을", "를")} 뒤로 옮김`, applies: false, expected: "나오던 것은 끊기지 않는다" },
    { label: "하나뿐", value: `예약한 ${josa(what, "이", "가")} 1개`, applies: false, expected: "옮길 곳이 없고 오류가 나지 않는다" },
    { label: "옮기는 도중 시작", value: `맨 앞 ${josa(what, "을", "를")} 옮기는 사이에 그 차례가 됨`, applies: true, expected: "같은 것이 두 번 나오거나 사라지지 않는다" },
  ] };
}

/** "노래 제목의 첫 글자만 적어도 찾을 수 있다" */
function findByFirstLetters(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)의 (첫 글자|초성)만 (?:적어도|입력해도|써도) 찾을 수 있다/);
  if (!m) return undefined;
  const [, what, part] = m;
  return { axis: "정상", note: `${what} ${part}로 찾기`, ask: `첫 글자가 "사"인지 초성 "ㅅ"인지, 결과가 많으면 무엇부터 보여 주는지에 따라`, points: [
    { label: "글자 하나", value: `"사"를 적음 (예: "사랑 노래")`, applies: true, expected: `"사"로 시작하는 ${josa(what, "이", "가")} 나온다` },
    { label: "초성", value: `"ㅅㄹ"을 적음 (예: "사랑 노래")`, applies: true, open: true, expected: "나오는지 기록해 PM에게 확인한다" },
    { label: "영어", value: `"l"과 "L"을 적음 (예: "Love Song")`, applies: true, expected: "둘 다 같은 결과가 나온다" },
    { label: "없음", value: `어떤 ${what}에도 없는 글자를 적음`, applies: false, expected: "없다고 알려 주고, 엉뚱한 것이 나오지 않는다" },
  ] };
}

/** "녹음은 본인만 들을 수 있다" */
function onlySelfPlays(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (?:본인|자기|올린 사람)만 (들을|볼|열|내려받을) 수 있다/);
  if (!m) return undefined;
  const [, what, act] = m;
  return { axis: "경계값", note: `${what} 본인만`, ask: `본인이 다른 사람에게 보내면 그 사람도 ${act} 수 있는지에 따라`, points: [
    { label: "본인", value: `${josa(what, "을", "를")} 만든 계정`, applies: true, expected: `${act} 수 있다` },
    { label: "다른 계정", value: `다른 계정으로 로그인해 그 ${what} 주소를 엶`, applies: false, expected: `${act} 수 없고, 제목 같은 내용도 보이지 않는다` },
    { label: "로그아웃", value: `로그아웃하고 그 ${what} 주소를 엶`, applies: false, expected: "로그인하라고 나온다" },
    { label: "같은 기기의 다음 사람", value: `같은 기기에서 다른 계정으로 바꿔 로그인`, applies: false, expected: `앞사람의 ${josa(what, "이", "가")} 목록에 남지 않는다` },
  ] };
}

/** "녹음을 공유하면 링크가 만들어진다" */
function linkOnShare(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[을를] 공유하면 (?:링크|주소)가 (?:만들어진다|생긴다|생성된다)/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "정상", note: `${what} 공유 링크`, ask: `링크를 언제까지 쓸 수 있고, 다시 막을 수 있는지에 따라`, points: [
    { label: "받은 사람이 엶", value: "로그인하지 않은 사람이 링크를 엶", applies: true, expected: `공유한 ${josa(what, "이", "가")} 열린다` },
    { label: "두 번 공유", value: `같은 ${josa(what, "을", "를")} 두 번 공유`, applies: true, open: true, expected: "같은 링크인지 새 링크인지 기록해 PM에게 확인한다" },
    { label: "지운 뒤", value: `공유한 ${josa(what, "을", "를")} 지운 뒤 링크를 엶`, applies: false, expected: "열리지 않고 없어졌다고 알 수 있다" },
    { label: "주소를 고침", value: "링크 끝 글자를 하나 바꿔 엶", applies: false, expected: `다른 사람의 ${josa(what, "이", "가")} 열리지 않는다` },
  ] };
}

/** "마이크가 고장 나면 직원을 부를 수 있다" */
function callStaffIfBroken(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] 고장 ?나면 ([가-힣]+)[을를] 부를 수 있다/);
  if (!m) return undefined;
  const [, what, who] = m;
  return { axis: "정상", note: `${josa(what, "이", "가")} 고장 나면 ${who} 부르기`, ask: `${josa(who, "이", "가")} 없는 시간에는 어떻게 하고, 고치는 동안 쓰지 못한 만큼 돌려주는지에 따라`, points: [
    { label: "부름", value: `${josa(what, "이", "가")} 고장 난 방에서 부름`, applies: true, expected: `어느 방인지 ${who}에게 전달되고, 부른 것을 알 수 있다` },
    { label: "여러 번 누름", value: "부르기를 5번 누름", applies: true, expected: "한 번만 부른 것으로 된다" },
    { label: "아무도 오지 않음", value: `부르고 10분 동안 ${josa(who, "이", "가")} 오지 않음`, applies: true, open: true, expected: "다시 부를 수 있는지 기록해 PM에게 확인한다" },
    { label: "취소", value: "부른 뒤 저절로 고쳐져 취소", applies: true, expected: `${who}에게도 취소된 것이 보인다` },
  ] };
}

/** "기계가 멈추면 쓰던 곡 수를 돌려준다" */
function giveBackOnStop(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] 멈추면 쓰던 ([가-힣]+)(?: 수)?[을를] 돌려준다/);
  if (!m) return undefined;
  const [, what, thing] = m;
  return { axis: "경계값", note: `${josa(what, "이", "가")} 멈추면 ${thing} 돌려줌`, ask: `부르던 도중이던 것까지 하나로 쳐서 돌려주는지에 따라`, points: [
    { label: "도중에 멈춤", value: `${thing} 3개 가운데 2개째 도중에 ${josa(what, "이", "가")} 멈춤`, applies: true, open: true, expected: "2개를 돌려주는지 1개를 돌려주는지 기록해 PM에게 확인한다" },
    { label: "시작하기 전", value: `${thing} 3개를 사고 시작하기 전에 ${josa(what, "이", "가")} 멈춤`, applies: true, expected: "3개를 모두 돌려준다" },
    { label: "다 쓴 뒤", value: `${josa(thing, "을", "를")} 다 쓴 뒤 ${josa(what, "이", "가")} 멈춤`, applies: false, expected: "돌려줄 것이 없다" },
    { label: "두 번 멈춤", value: `다시 켠 뒤 바로 또 멈춤`, applies: true, expected: "같은 것을 두 번 돌려주지 않는다" },
  ] };
}

/** "기계가 돈을 먹으면 신고한 뒤 돌려받는다" */
function moneyEaten(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] 돈을 먹으면 신고(?:한 뒤|하고|하면) 돌려받는다/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "정상", note: `${josa(what, "이", "가")} 돈을 먹음`, ask: `넣은 돈을 무엇으로 확인하고, 무엇으로 며칠 안에 돌려주는지에 따라`, points: [
    { label: "기록이 있음", value: `${what}에 1,000원을 넣은 기록이 있고 곡이 생기지 않음`, applies: true, expected: "1,000원을 돌려받는다" },
    { label: "기록이 없음", value: `${what}에 넣은 기록이 없는데 신고`, applies: true, open: true, expected: "어떻게 하는지 기록해 PM에게 확인한다" },
    { label: "제대로 됨", value: `곡이 생겼는데 신고`, applies: false, expected: "돌려받지 못하고 이유를 알 수 있다" },
    { label: "두 번 신고", value: "같은 일을 두 번 신고", applies: true, expected: "한 번만 돌려받는다" },
  ] };
}

/** "문 닫기 한 시간 전에는 들어갈 수 없다" */
function noEntryBeforeClose(text: string): Situations | undefined {
  const m = text.match(/^문 ?(?:닫기|을 닫기) (한 시간|두 시간|\d+시간|\d+분) 전(?:에는|부터는|부터) (?:들어갈|입장할) 수 없다/);
  if (!m) return undefined;
  const [, span] = m;
  const min = ({ "한 시간": 60, "두 시간": 120 } as Record<string, number>)[span] ?? parseInt(span) * (span.endsWith("시간") ? 60 : 1);
  const at = (x: number) => new Date(Date.UTC(2020, 0, 1, 18, 0) - x * 60_000).toISOString().slice(11, 16);
  return { axis: "경계값", note: `문 닫기 ${span} 전부터 못 들어감`, ask: `이미 표를 산 사람에게 돈을 돌려주는지에 따라`, points: [
    { label: `${at(min + 1)}`, value: `18:00에 닫는 날 ${at(min + 1)}에 들어감`, applies: true, expected: "들어갈 수 있다" },
    { label: `${at(min)}`, value: `18:00에 닫는 날 ${at(min)}에 들어감`, applies: false, expected: "들어갈 수 없고 이유를 알 수 있다" },
    { label: "안에 있던 사람", value: `${at(min + 60)}에 들어와 ${at(min - 1)}에 안에 있음`, applies: true, expected: "18:00까지 있을 수 있다" },
    { label: "일찍 닫는 날", value: `17:00에 닫는 날 ${at(min + 59)}에 들어감`, applies: false, expected: "그날 닫는 시각을 기준으로 막힌다" },
  ] };
}

/** "비가 오면 입장료를 반값으로 받는다" */
function halfIfRain(text: string): Situations | undefined {
  const m = text.match(/^(비|눈)[이가] 오면 ([가-힣]+)[을를] (?:반값으로|반만|절반만) (?:받는다|낸다)/);
  if (!m) return undefined;
  const [, sky, fee] = m;
  return { axis: "경계값", note: `${josa(sky, "이", "가")} 오면 ${fee} 반값`, ask: `${josa(sky, "이", "가")} 오는지를 무엇으로 정하고, 산 뒤에 오면 돌려주는지에 따라`, points: [
    { label: `${josa(sky, "이", "가")} 옴`, value: `${josa(sky, "이", "가")} 오는 날, 원래 ${fee} 5,000원`, applies: true, expected: "2,500원이다" },
    { label: `${josa(sky, "이", "가")} 오지 않음`, value: `맑은 날, 원래 ${fee} 5,000원`, applies: false, expected: "5,000원이다" },
    { label: `산 뒤에 ${josa(sky, "이", "가")} 옴`, value: `맑을 때 5,000원에 사고 30분 뒤 ${josa(sky, "이", "가")} 옴`, applies: true, open: true, expected: "차액을 돌려주는지 기록해 PM에게 확인한다" },
    { label: "다른 할인과 함께", value: `${josa(sky, "이", "가")} 오는 날 다른 할인을 함께 씀`, applies: true, open: true, expected: "함께 깎아 주는지 기록해 PM에게 확인한다" },
  ] };
}

/** "단체는 20명부터 10% 깎아 준다" */
function groupOffFrom(text: string): Situations | undefined {
  const m = text.match(/^단체는 (\d+)명부터 (\d+)% (?:깎아 준다|할인한다|할인해 준다)/);
  if (!m) return undefined;
  const [n, rate] = [Number(m[1]), Number(m[2])];
  const s = (x: number) => x.toLocaleString("en-US");
  return { axis: "경계값", note: `${n}명부터 ${rate}% 할인`, ask: `함께 오지 않고 나눠 들어와도 단체로 보는지에 따라`, points: [
    { label: `${n - 1}명`, value: `${n - 1}명, 한 사람 5,000원`, applies: false, expected: `${s((n - 1) * 5000)}원이다` },
    { label: `${n}명`, value: `${n}명, 한 사람 5,000원`, applies: true, expected: `${s(n * 50 * (100 - rate))}원이다` },
    { label: "한 명이 빠짐", value: `${n}명으로 산 뒤 1명이 취소`, applies: true, open: true, expected: "할인을 그대로 두는지 기록해 PM에게 확인한다" },
    { label: "무료인 사람이 섞임", value: `돈을 내는 ${n - 1}명과 무료인 아기 1명`, applies: true, open: true, expected: `${n}명으로 세는지 기록해 PM에게 확인한다` },
  ] };
}

/** "유모차는 신분증을 맡기고 빌린다" */
function lendForId(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] 신분증을 맡기고 빌린다/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "정상", note: `신분증 맡기고 ${what} 빌리기`, ask: `신분증이 없는 사람은 무엇을 맡기고, 돌려주지 않으면 어떻게 하는지에 따라`, points: [
    { label: "맡김", value: `신분증을 맡기고 ${josa(what, "을", "를")} 빌림`, applies: true, expected: "빌린 것과 맡긴 것이 함께 기록된다" },
    { label: "신분증 없음", value: `신분증 없이 ${josa(what, "을", "를")} 빌리려 함`, applies: false, expected: "빌릴 수 없고 이유를 알 수 있다" },
    { label: "돌려줌", value: `${josa(what, "을", "를")} 돌려줌`, applies: true, expected: "신분증을 돌려준 것까지 기록되어야 끝난다" },
    { label: "모두 빌려줌", value: `남은 ${josa(what, "이", "가")} 없음`, applies: false, expected: "빌릴 수 없고 없다고 보인다" },
  ] };
}

/** "동물 앞에서 QR 코드를 찍으면 설명이 나온다" */
function scanToRead(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+) 앞에서 QR ?코드를 찍으면 ([가-힣]+)[이가] (?:나온다|보인다|뜬다)/);
  if (!m) return undefined;
  const [, where, what] = m;
  return { axis: "정상", note: `${where} 앞 QR 코드로 ${what}`, ask: `다른 나라 말로도 나오는지에 따라`, points: [
    { label: "찍음", value: `${where} 앞의 QR 코드를 찍음`, applies: true, expected: `그 ${where}의 ${josa(what, "이", "가")} 나온다` },
    { label: "인터넷이 느림", value: `인터넷이 느린 곳에서 찍음`, applies: true, expected: "불러오는 중임을 알 수 있고 빈 화면으로 멈추지 않는다" },
    { label: "QR 코드가 상함", value: `한쪽이 찢어진 QR 코드를 찍음`, applies: true, open: true, expected: "읽지 못하면 다른 방법으로 볼 수 있는지 기록해 PM에게 확인한다" },
    { label: "내용이 바뀐 뒤", value: `${josa(what, "을", "를")} 고친 뒤 같은 코드를 찍음`, applies: true, expected: `고친 ${josa(what, "이", "가")} 나온다` },
  ] };
}

/** "먹이 주기는 하루 두 번 열린다" */
function timesADay(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] 하루 (두|세|네) 번 (?:열린다|시작한다|한다)/);
  if (!m) return undefined;
  const [, what, num] = m;
  return { axis: "정상", note: `${what} 하루 ${num} 번`, ask: `몇 시에 하고, 쉬는 날이나 비 오는 날에도 하는지에 따라`, points: [
    { label: "다음 시각", value: `첫 번째가 끝난 뒤 ${what} 화면을 엶`, applies: true, expected: "다음에 하는 시각이 보인다" },
    { label: "그날 마지막이 끝남", value: `${num} 번이 모두 끝난 뒤 화면을 엶`, applies: true, expected: "오늘은 끝났고 다음에 언제인지 알 수 있다" },
    { label: "하는 중", value: `하고 있는 때 화면을 엶`, applies: true, expected: "지금 하는 중임을 알 수 있다" },
    { label: "갑자기 취소", value: `시작하기 10분 전에 취소됨`, applies: true, open: true, expected: "예약한 사람에게 알리는지 기록해 PM에게 확인한다" },
  ] };
}

/** "새로 태어난 동물의 이름을 투표로 정한다" */
function nameByVote(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)의 이름을 투표로 (?:정한다|고른다|뽑는다)/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "정상", note: `${what} 이름 투표`, ask: `한 사람이 몇 표이고, 나쁜 말이 후보에 오르면 누가 막는지에 따라`, points: [
    { label: "가장 많은 이름", value: "가 10표, 나 9표로 끝남", applies: true, expected: "가로 정해진다" },
    { label: "같은 표", value: "가 10표, 나 10표로 끝남", applies: true, open: true, expected: "어떻게 정하는지 기록해 PM에게 확인한다" },
    { label: "끝난 뒤", value: "투표가 끝난 뒤 표를 던짐", applies: false, expected: "받지 않고 끝났음을 알 수 있다" },
    { label: "다시 투표", value: "같은 사람이 두 번째로 표를 던짐", applies: true, open: true, expected: "표가 늘지 않는지, 바뀌는지 기록해 PM에게 확인한다" },
  ] };
}

/** "지금 있는 곳에서 가까운 화장실을 알려 준다" */
function nearestPlace(text: string): Situations | undefined {
  const m = text.match(/^지금 있는 곳에서 (?:가장 )?가까운 ([가-힣]+)[을를] (?:알려 준다|보여 준다|찾아 준다)/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "정상", note: `가까운 ${what}`, ask: `곧은 거리로 재는지 걷는 길로 재는지에 따라`, points: [
    { label: "가장 가까운 곳", value: `50m와 200m 거리에 ${josa(what, "이", "가")} 있음`, applies: true, expected: "50m 떨어진 곳이 먼저 나온다" },
    { label: "걸으며 봄", value: `화면을 켠 채 다른 ${what} 쪽으로 옮겨 감`, applies: true, expected: "새로 가까워진 곳이 나온다" },
    { label: "문을 닫은 곳", value: `가장 가까운 ${josa(what, "이", "가")} 고치는 중`, applies: false, expected: "빼고 보여 주거나 쓸 수 없다고 알 수 있다" },
    { label: "위치를 끔", value: "위치 권한을 끔", applies: true, open: true, expected: "오류 화면이 아니라 전체 지도를 볼 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "걷기 힘든 사람에게는 계단이 없는 길을 알려 준다" */
function stepFreeWay(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)에게는 (계단|턱|언덕)[이가] 없는 길을 (?:알려 준다|보여 준다|안내한다)/);
  if (!m) return undefined;
  const [, who, bad] = m;
  return { axis: "정상", note: `${josa(bad, "이", "가")} 없는 길`, ask: `누가 ${who}인지 앱이 어떻게 아는지에 따라`, points: [
    { label: "돌아가는 길이 있음", value: `짧은 길에 ${josa(bad, "이", "가")} 있고 돌아가는 길에는 없음`, applies: true, expected: "돌아가는 길을 알려 준다" },
    { label: "그런 길이 없음", value: `모든 길에 ${josa(bad, "이", "가")} 있음`, applies: true, expected: `${josa(bad, "이", "가")} 있다고 미리 알려 준다` },
    { label: "승강기가 고장", value: "알려 준 길의 승강기가 고장", applies: true, open: true, expected: "다른 길을 알려 주는지 기록해 PM에게 확인한다" },
    { label: "설정을 끔", value: "설정을 끄고 같은 곳을 찾음", applies: false, expected: "가장 짧은 길을 알려 준다" },
  ] };
}

/** "아이를 잃어버리면 방송을 부탁할 수 있다" */
function callForLost(text: string): Situations | undefined {
  const m = text.match(/^(아이|일행|반려견)[을를] 잃어버리면 (방송|도움)[을를] (?:부탁할|요청할) 수 있다/);
  if (!m) return undefined;
  const [, who, what] = m;
  return { axis: "정상", note: `${who} 찾는 ${what}`, ask: `어떤 내용을 받고, 이름처럼 알리면 안 되는 것은 무엇인지에 따라`, points: [
    { label: "부탁함", value: `옷차림과 헤어진 곳을 적고 ${josa(what, "을", "를")} 부탁`, applies: true, expected: "받았다는 것과 어디로 가야 하는지 알 수 있다" },
    { label: "내용이 모자람", value: "헤어진 곳을 비워 둠", applies: true, open: true, expected: "급한 일이라 막지 않고 받는지 기록해 PM에게 확인한다" },
    { label: "찾음", value: `${josa(who, "을", "를")} 찾아 부탁을 취소`, applies: true, expected: `직원에게도 보이고 ${josa(what, "이", "가")} 나가지 않는다` },
    { label: "두 사람이 부탁", value: `부모 두 사람이 같은 ${josa(who, "을", "를")} 따로 부탁`, applies: true, open: true, expected: "하나로 묶이는지 기록해 PM에게 확인한다" },
  ] };
}

/** "셔틀버스는 15분마다 온다" */
function comesEvery(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (\d+)분마다 (?:온다|다닌다|출발한다|떠난다)/);
  if (!m) return undefined;
  const [what, n] = [m[1], Number(m[2])];
  const at = (x: number) => new Date(Date.UTC(2020, 0, 1, 10, 0) + x * 60_000).toISOString().slice(11, 16);
  return { axis: "경계값", note: `${what} ${n}분마다`, ask: `첫차와 막차가 몇 시이고, 주말에도 같은지에 따라`, points: [
    { label: "떠난 바로 뒤", value: `10:00 차가 떠난 뒤 10:01에 봄`, applies: true, expected: `다음은 ${at(n)}, 남은 시간은 ${n - 1}분이다` },
    { label: "오기 1분 전", value: `${at(n - 1)}에 봄`, applies: true, expected: "남은 시간은 1분이다" },
    { label: "늦게 옴", value: `${at(n)} 차가 5분 늦음`, applies: true, open: true, expected: "남은 시간이 0분에 멈춰 있지 않은지 기록해 PM에게 확인한다" },
    { label: "막차 뒤", value: "막차가 떠난 뒤에 봄", applies: false, expected: "끝났음을 알 수 있고 다음 날 첫차를 오늘 것처럼 보이지 않는다" },
  ] };
}

/** "자리가 없으면 다음 버스를 기다린다" */
function waitNextIfFull(text: string): Situations | undefined {
  const m = text.match(/^자리가 없으면 다음 ([가-힣]+)[을를] 기다린다/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "경계값", note: `자리가 없으면 다음 ${what}`, ask: `먼저 온 사람부터 타는지, 자리가 없는지를 미리 알 수 있는지에 따라`, points: [
    { label: "한 자리 남음", value: "남은 자리 1개, 한 사람이 탐", applies: true, expected: "탈 수 있다" },
    { label: "자리 없음", value: "남은 자리 0개", applies: false, expected: `탈 수 없고 다음 ${josa(what, "이", "가")} 언제인지 알 수 있다` },
    { label: "둘이 한 자리", value: "남은 자리 1개, 일행이 두 사람", applies: true, open: true, expected: "어떻게 하는지 기록해 PM에게 확인한다" },
    { label: `마지막 ${what}`, value: `마지막 ${what}에 자리가 없음`, applies: true, open: true, expected: "다른 방법을 알려 주는지 기록해 PM에게 확인한다" },
  ] };
}

/** "막차는 오후 5시 30분에 떠난다" */
function lastOneLeaves(text: string): Situations | undefined {
  const m = text.match(/^막차는 (오전|오후)? ?(\d{1,2})시(?: (\d{1,2})분)?에 (?:떠난다|출발한다|있다)/);
  if (!m) return undefined;
  const min = ((Number(m[2]) % 12) + (m[1] === "오후" ? 12 : m[1] || Number(m[2]) < 12 ? 0 : 12)) * 60 + Number(m[3] ?? 0);
  const at = (x: number) => new Date(Date.UTC(2020, 0, 1) + x * 60_000).toISOString().slice(11, 16);
  return { axis: "경계값", note: `막차 ${at(min)}`, ask: `막차 전에 미리 알리는지에 따라`, points: [
    { label: `${at(min - 1)}`, value: `${at(min - 1)}에 정류장에 옴`, applies: true, expected: "막차를 탈 수 있다" },
    { label: `${at(min + 1)}`, value: `${at(min + 1)}에 정류장에 옴`, applies: false, expected: "끝났다고 보이고, 오지 않을 차를 기다리게 하지 않는다" },
    { label: "막차가 늦음", value: `막차가 10분 늦어 ${at(min + 5)}에 봄`, applies: true, open: true, expected: "아직 오지 않은 것을 알 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "12시간이 지나면 1시간마다 2,000원을 더 받는다" */
function extraEachHour(text: string): Situations | undefined {
  const m = text.match(/^(\d+)시간이 (?:지나면|넘으면) (\d+)시간마다 ([\d,]+)원을 더 (?:받는다|낸다)/);
  if (!m) return undefined;
  const [from, step, fee] = [Number(m[1]), Number(m[2]), Number(m[3].replace(/,/g, ""))];
  const won = (n: number) => (n * fee).toLocaleString("en-US");
  return { axis: "경계값", note: `${from}시간 뒤 ${step}시간마다 ${won(1)}원`, points: [
    { label: `${from}시간`, value: `${from}시간 0분 만에 나감`, applies: false, expected: "더 받지 않는다" },
    { label: `${from + step}시간`, value: `${from + step}시간 0분 만에 나감`, applies: true, expected: `${won(1)}원을 더 받는다` },
    { label: `${from + step * 3}시간`, value: `${from + step * 3}시간 0분 만에 나감`, applies: true, expected: `${won(3)}원을 더 받는다` },
    { label: `${step}시간을 다 채우지 않음`, value: `${from}시간 1분 만에 나감`, applies: true, open: true, expected: `${won(1)}원을 받는지, 더 받지 않는지 기록해 PM에게 확인한다` },
  ] };
}

/** "밤 10시부터 청소년은 보호자 없이 들어올 수 없다" */
function minorAtNight(text: string): Situations | undefined {
  const m = text.match(/^(?:밤|오후) (\d{1,2})시부터 (청소년|어린이|미성년자)[은는] (?:보호자|어른) 없이 (?:들어올|들어갈|입장할|있을) 수 없다/);
  if (!m) return undefined;
  const [h, who] = [(Number(m[1]) % 12) + 12, m[2]];
  return { axis: "경계값", note: `${h}:00부터 ${who} 혼자 못 들어감`, ask: `나이를 무엇으로 확인하고, 그 전에 들어와 있던 ${who}은 내보내는지에 따라`, points: [
    { label: `${h - 1}:59`, value: `${h - 1}:59에 ${who} 혼자 들어감`, applies: false, expected: "들어갈 수 있다" },
    { label: `${h}:00`, value: `${h}:00에 ${who} 혼자 들어감`, applies: true, expected: "들어갈 수 없고 이유를 알 수 있다" },
    { label: "보호자와 함께", value: `${h}:00에 ${who}이 보호자와 함께 들어감`, applies: false, expected: "들어갈 수 있다" },
    { label: "미리 들어와 있음", value: `${h - 1}:30에 혼자 들어와 ${h}:00가 됨`, applies: true, open: true, expected: "나가야 하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "옷장 열쇠를 잃어버리면 1만 원을 낸다" */
function payForLost(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[을를] 잃어버리면 (\d+만|[\d,]+) ?원을 (?:낸다|받는다|물어낸다)/);
  if (!m) return undefined;
  const [, what] = m;
  const fee = (m[2].endsWith("만") ? parseInt(m[2]) * 10_000 : Number(m[2].replace(/,/g, ""))).toLocaleString("en-US");
  return { axis: "정상", note: `${josa(what, "을", "를")} 잃어버리면 ${fee}원`, ask: `나중에 찾으면 돈을 돌려주는지에 따라`, points: [
    { label: "잃어버림", value: `${josa(what, "을", "를")} 잃어버렸다고 알림`, applies: true, expected: `${fee}원이 더해지고 무엇 때문인지 보인다` },
    { label: "잃어버리지 않음", value: `${josa(what, "을", "를")} 돌려줌`, applies: false, expected: "더 내지 않는다" },
    { label: "내기 전에 찾음", value: "잃어버렸다고 알린 뒤 계산하기 전에 찾음", applies: true, expected: "더해진 돈이 빠진다" },
    { label: "다른 사람이 주움", value: `잃어버린 ${josa(what, "을", "를")} 다른 사람이 씀`, applies: true, open: true, expected: "막히는지 기록해 PM에게 확인한다" },
  ] };
}

/** "수건은 한 사람에게 두 장씩 드린다" */
function fewPerHead(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] 한 사람(?:에게|당) (한|두|세|네|\d+) ?(장|개|병|벌)씩 (?:드린다|준다|나눠 준다)/);
  if (!m) return undefined;
  const [, what, num, unit] = m;
  const n = ({ 한: 1, 두: 2, 세: 3, 네: 4 } as Record<string, number>)[num] ?? Number(num);
  return { axis: "정상", note: `한 사람에게 ${what} ${n}${unit}`, ask: `더 달라고 하면 돈을 받는지에 따라`, points: [
    { label: "한 사람", value: "한 사람이 들어옴", applies: true, expected: `${n}${unit}이다` },
    { label: "세 사람", value: "세 사람이 함께 들어옴", applies: true, expected: `${n * 3}${unit}이다` },
    { label: "이미 받음", value: `${n}${unit}을 받은 사람이 다시 받으려 함`, applies: false, expected: "이미 받은 것을 알 수 있다" },
    { label: "모자람", value: `남은 ${josa(what, "이", "가")} ${n * 3 - 1}${unit}인데 세 사람이 옴`, applies: true, open: true, expected: "어떻게 하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "손목 열쇠로 먼저 먹고 나갈 때 한꺼번에 계산한다" */
function payAllAtExit(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)(?:으로|로) 먼저 (먹고|쓰고|사고) 나갈 때 한꺼번에 (?:계산한다|낸다|결제한다)/);
  if (!m) return undefined;
  const [, what] = m;
  return { axis: "정상", note: "나갈 때 한꺼번에 계산", ask: `여럿이 와서 한 사람이 모두 낼 수 있는지에 따라`, points: [
    { label: "세 번 씀", value: `${josa(what, "으로", "로")} 3,000원, 5,000원, 2,000원을 씀`, applies: true, expected: "10,000원이고 세 가지가 모두 보인다" },
    { label: "쓴 것이 없음", value: "아무것도 쓰지 않고 나감", applies: true, expected: "0원이고 바로 나갈 수 있다" },
    { label: "하나를 물림", value: "5,000원짜리를 물린 뒤 나감", applies: true, expected: "5,000원이다" },
    { label: "계산하는 사이에 또 씀", value: "계산을 누른 뒤 매점에서 하나를 더 삼", applies: true, open: true, expected: "빠지지 않는지 기록해 PM에게 확인한다" },
  ] };
}

/** "식혜를 열 번 사면 한 번은 공짜이다" */
function freeAfterBuys(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[을를] (다섯|여섯|열|\d+) ?번 사면 한 번은 (?:공짜|무료)(?:이다|다)/);
  if (!m) return undefined;
  const what = m[1];
  const n = ({ 다섯: 5, 여섯: 6, 열: 10 } as Record<string, number>)[m[2]] ?? Number(m[2]);
  return { axis: "경계값", note: `${what} ${n}번 사면 한 번 공짜`, ask: `한 번에 여러 개를 사면 몇 번으로 세고, 공짜로 받은 것도 세는지에 따라`, points: [
    { label: `${n - 1}번`, value: `${josa(what, "을", "를")} ${n - 1}번 삼`, applies: false, expected: "아직 공짜가 없고 1번 남은 것을 알 수 있다" },
    { label: `${n}번`, value: `${josa(what, "을", "를")} ${n}번 삼`, applies: true, expected: "공짜로 한 번 받을 수 있다" },
    { label: "공짜를 쓴 뒤", value: `공짜를 쓰고 ${josa(what, "을", "를")} 1번 더 삼`, applies: true, expected: "처음부터 다시 센다" },
    { label: "산 것을 물림", value: `${n}번을 채운 뒤 하나를 물림`, applies: true, open: true, expected: "공짜가 사라지는지 기록해 PM에게 확인한다" },
  ] };
}

/** "탕마다 지금 물 온도를 보여 준다" */
function nowValueEach(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)마다 지금 ([가-힣 ]*온도|습도)[을를] (?:보여 준다|표시한다|알려 준다)/);
  if (!m) return undefined;
  const [, place, what] = m;
  return { axis: "정상", note: `${place}마다 ${what}`, ask: `몇 분마다 새로 재는지에 따라`, points: [
    { label: "서로 다름", value: `두 ${place}의 ${josa(what, "이", "가")} 서로 다름`, applies: true, expected: `${place}마다 제 ${josa(what, "이", "가")} 보인다` },
    { label: "바뀜", value: `화면을 켜 둔 채 ${josa(what, "이", "가")} 바뀜`, applies: true, expected: "바뀐 값이 보인다" },
    { label: "재는 기계가 멈춤", value: `한 ${place}의 재는 기계가 멈춤`, applies: true, expected: "옛 값을 지금 값처럼 보이지 않는다" },
    { label: "쉬는 곳", value: `청소하느라 쉬는 ${place}`, applies: true, open: true, expected: "어떻게 보이는지 기록해 PM에게 확인한다" },
  ] };
}

/** "세신은 순서가 다가오면 알려 준다" */
function tellNearTurn(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (?:순서|차례)가 다가오면 (?:알려 준다|알린다|알림을 보낸다)/);
  if (!m) return undefined;
  const what = m[1];
  return { axis: "정상", note: `${what} 순서 알림`, ask: `몇 명이 남았을 때나 몇 분 전에 알리는지에 따라`, points: [
    { label: "앞사람이 빠짐", value: "앞의 두 사람이 취소함", applies: true, expected: "당겨진 순서로 알린다" },
    { label: "이미 취소함", value: `${josa(what, "을", "를")} 취소한 뒤 그 순서가 됨`, applies: false, expected: "알리지 않는다" },
    { label: "알림을 끔", value: "앱 알림을 꺼 둠", applies: true, expected: "앱을 열면 남은 순서를 볼 수 있다" },
    { label: "오지 않음", value: "알린 뒤에도 오지 않음", applies: true, open: true, expected: "다음 사람으로 넘어가는지 기록해 PM에게 확인한다" },
  ] };
}

/** "수면실은 빈자리를 골라서 쓴다" */
function pickFreeSpot(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] 빈자리를 골라(?:서)? (?:쓴다|앉는다|눕는다|사용한다)/);
  if (!m) return undefined;
  const what = m[1];
  return { axis: "정상", note: `${what} 빈자리 고르기`, ask: `자리를 비우면 몇 분 뒤에 빈자리로 보는지에 따라`, points: [
    { label: "빈자리", value: "빈자리를 고름", applies: true, expected: "내 자리가 되고 다른 사람에게 찬 자리로 보인다" },
    { label: "둘이 함께 고름", value: "두 사람이 같은 자리를 거의 동시에 고름", applies: true, expected: "한 사람만 되고 다른 사람은 다시 고를 수 있다" },
    { label: "찬 자리", value: "다른 사람이 쓰는 자리를 고름", applies: false, expected: "고를 수 없다" },
    { label: "자리를 옮김", value: "쓰던 사람이 다른 빈자리를 고름", applies: true, open: true, expected: "앞자리가 비는지 기록해 PM에게 확인한다" },
  ] };
}

/** "계산하지 않으면 문이 열리지 않는다" */
function noExitUnpaid(text: string): Situations | undefined {
  if (!/^계산(?:하지 않으면|을 하지 않으면|을 마치지 않으면) (?:나가는 )?문이 열리지 않는다/.test(text)) return undefined;
  return { axis: "정상", note: "계산해야 나감", ask: `불이 나거나 정전이 되면 문이 저절로 열리는지에 따라`, points: [
    { label: "계산함", value: "모두 계산하고 문 앞에 섬", applies: true, expected: "문이 열린다" },
    { label: "계산하지 않음", value: "낼 돈이 남은 채 문 앞에 섬", applies: false, expected: "열리지 않고 얼마를 어디서 내는지 알 수 있다" },
    { label: "결제가 실패", value: "카드 결제가 실패한 뒤 문 앞에 섬", applies: false, expected: "열리지 않고 다시 낼 수 있다" },
    { label: "두 사람이 한꺼번에", value: "계산한 사람 뒤에 계산하지 않은 사람이 붙어 섬", applies: true, open: true, expected: "한 사람만 나가는지 기록해 PM에게 확인한다" },
  ] };
}

/** "두고 간 물건은 한 달 동안 맡아 둔다" */
function holdLostThings(text: string): Situations | undefined {
  const m = text.match(/^(?:두고 간|잃어버린|주운) 물건은 (한 달|두 달|일주일|\d+일|\d+개월) 동안 (?:맡아 둔다|맡아 준다|보관한다)/);
  if (!m) return undefined;
  const span = m[1];
  return { axis: "경계값", note: `두고 간 물건 ${span} 맡기`, ask: `${josa(span, "이", "가")} 지나면 버리는지, 그 전에 알리는지에 따라`, points: [
    { label: "찾으러 옴", value: `${josa(span, "이", "가")} 되기 하루 전에 찾으러 옴`, applies: true, expected: "돌려받을 수 있고 돌려준 것이 기록된다" },
    { label: "지난 뒤", value: `${josa(span, "이", "가")} 지난 다음 날 찾으러 옴`, applies: false, expected: "맡아 두는 기간이 끝났음을 알 수 있다" },
    { label: "주인이 맞는지", value: "다른 사람이 자기 것이라고 함", applies: true, open: true, expected: "어떻게 확인하는지 기록해 PM에게 확인한다" },
    { label: "상하는 물건", value: "먹을 것을 두고 감", applies: true, open: true, expected: `${span} 맡아 두는지 기록해 PM에게 확인한다` },
  ] };
}

/** "세차는 30분 단위로 예약한다" */
function bookByStep(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (10|15|20|30)분 단위로 (?:예약한다|예약할 수 있다|예약을 받는다)/);
  if (!m) return undefined;
  const [what, n] = [m[1], Number(m[2])];
  return { axis: "경계값", note: `${what} ${n}분 단위 예약`, ask: `한 번에 몇 분까지 예약할 수 있는지에 따라`, points: [
    { label: `10:${n}`, value: `10:${n}에 예약`, applies: true, expected: "예약할 수 있다" },
    { label: `10:${n + 5}`, value: `10:${n + 5}에 예약`, applies: false, expected: "고를 수 없다" },
    { label: "이미 찬 시간", value: `다른 차가 예약한 10:${n}`, applies: false, expected: "고를 수 없고 찬 것이 보인다" },
    { label: "지난 시간", value: `지금 10:${n}인데 10:00을 고름`, applies: false, expected: "고를 수 없다" },
  ] };
}

/** "비 예보가 있으면 예약한 사람에게 알려 준다" */
function tellIfForecast(text: string): Situations | undefined {
  const m = text.match(/^(비|눈|태풍) 예보가 있으면 예약한 (?:사람|손님|고객)에게 (?:알려 준다|알린다|알림을 보낸다)/);
  if (!m) return undefined;
  const sky = m[1];
  return { axis: "정상", note: `${sky} 예보 알림`, ask: `며칠 전 예보를 보고, 몇 % 이상일 때 알리는지에 따라`, points: [
    { label: "예보가 있음", value: `예약한 날에 ${sky} 예보가 있음`, applies: true, expected: "예약한 사람에게 알리고, 바꾸거나 취소하는 곳으로 갈 수 있다" },
    { label: "다른 날 예보", value: `예약하지 않은 날에만 ${sky} 예보가 있음`, applies: false, expected: "알리지 않는다" },
    { label: "예보가 바뀜", value: `알린 뒤 ${sky} 예보가 사라짐`, applies: true, open: true, expected: "다시 알리는지 기록해 PM에게 확인한다" },
    { label: "취소한 사람", value: `예약을 취소한 뒤 ${sky} 예보가 생김`, applies: false, expected: "알리지 않는다" },
  ] };
}

/** "비가 와서 취소하면 수수료를 받지 않는다" */
function noFeeIfRain(text: string): Situations | undefined {
  const m = text.match(/^(비|눈)[이가] 와서 취소하면 (?:취소 )?수수료를 받지 않는다/);
  if (!m) return undefined;
  const it = josa(m[1], "이", "가");
  return { axis: "정상", note: `${it} 와서 취소`, ask: `${it} 온 것을 어디 날씨로 확인하는지에 따라`, points: [
    { label: `${it} 옴`, value: `${it} 오는 날 취소`, applies: true, expected: "수수료가 0원이다" },
    { label: `${it} 오지 않음`, value: "맑은 날 같은 시각에 취소", applies: false, expected: "원래 수수료를 받는다" },
    { label: "예보만 있음", value: `${it} 온다는 예보만 있고 아직 오지 않을 때 취소`, applies: true, open: true, expected: "수수료를 받는지 기록해 PM에게 확인한다" },
    { label: "취소한 뒤에 옴", value: `맑을 때 취소하고 한 시간 뒤 ${it} 옴`, applies: true, open: true, expected: "돌려주는지 기록해 PM에게 확인한다" },
  ] };
}

/** "차 번호를 등록하면 다음부터 적지 않아도 된다" */
function savedForNext(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[을를] (?:등록|저장)하면 다음부터 (?:다시 )?(?:적지|입력하지) 않아도 된다/);
  if (!m) return undefined;
  const what = m[1];
  return { axis: "정상", note: `${what} 다음부터 안 적기`, points: [
    { label: "다음에 옴", value: `${josa(what, "을", "를")} 등록하고 다음 예약을 함`, applies: true, expected: `${josa(what, "이", "가")} 이미 채워져 있다` },
    { label: "두 개를 등록", value: `${josa(what, "을", "를")} 두 개 등록함`, applies: true, expected: "어느 것인지 고를 수 있다" },
    { label: "바꿈", value: `${josa(what, "을", "를")} 고친 뒤 예약함`, applies: true, expected: "고친 것이 채워진다" },
    { label: "다른 사람이 등록한 것", value: `다른 계정이 이미 등록한 ${josa(what, "을", "를")} 등록`, applies: true, open: true, expected: "받는지 기록해 PM에게 확인한다" },
  ] };
}

/** "세차권 10장을 사면 1장을 더 준다" */
function oneMoreOnPack(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+) (\d+)(장|개|병|번)을? 사면 (\d+)(?:장|개|병|번)[을를]? 더 (?:준다|드린다)/);
  if (!m) return undefined;
  const [, what, , unit] = m;
  const [n, plus] = [Number(m[2]), Number(m[4])];
  return { axis: "경계값", note: `${what} ${n}${unit}에 ${plus}${unit} 더`, ask: `더 받은 것까지 돌려줘야 하는지, 언제까지 쓸 수 있는지에 따라`, points: [
    { label: `${n - 1}${unit}`, value: `${what} ${n - 1}${unit}을 삼`, applies: false, expected: `${n - 1}${unit}이다` },
    { label: `${n}${unit}`, value: `${what} ${n}${unit}을 삼`, applies: true, expected: `${n + plus}${unit}이다` },
    { label: `${n * 2}${unit}`, value: `${what} ${n * 2}${unit}을 한 번에 삼`, applies: true, open: true, expected: `${(n + plus) * 2}${unit}인지 ${n * 2 + plus}${unit}인지 기록해 PM에게 확인한다` },
    { label: "나눠 삼", value: `${n - 1}${unit}을 사고 다음 날 1${unit}을 더 삼`, applies: true, open: true, expected: "더 주는지 기록해 PM에게 확인한다" },
  ] };
}

/** "세차권은 가족끼리 나눠 쓸 수 있다" */
function shareInFamily(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (가족|친구|일행)끼리 (?:나눠|함께|같이) 쓸 수 있다/);
  if (!m) return undefined;
  const [, what, who] = m;
  return { axis: "정상", note: `${what} ${who}끼리 나눠 쓰기`, ask: `${josa(who, "을", "를")} 어떻게 확인하고 몇 명까지인지에 따라`, points: [
    { label: `${josa(who, "이", "가")} 씀`, value: `${josa(who, "으로", "로")} 묶인 다른 계정이 1장을 씀`, applies: true, expected: "두 사람 모두에게 1장 줄어 보인다" },
    { label: "묶이지 않은 사람", value: `${josa(who, "으로", "로")} 묶이지 않은 계정이 쓰려 함`, applies: false, expected: "쓸 수 없고 이유를 알 수 있다" },
    { label: "마지막 한 장", value: "남은 1장을 두 사람이 거의 동시에 씀", applies: true, expected: "한 사람만 쓸 수 있고 음수가 되지 않는다" },
    { label: "묶음에서 빠짐", value: `${who} 묶음에서 빠진 사람이 쓰려 함`, applies: false, expected: "쓸 수 없다" },
  ] };
}

/** "세차한 다음 날 비가 오면 한 번 더 무료로 해 준다" */
function againIfRain(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)한 다음 날 (비|눈)[이가] 오면 한 번 더 (?:무료로|공짜로) 해 준다/);
  if (!m) return undefined;
  const [, act, sky] = m;
  const it = josa(sky, "이", "가");
  return { axis: "경계값", note: `${act} 다음 날 ${it} 오면 한 번 더`, ask: `얼마나 와야 하고 며칠 안에 다시 와야 하는지에 따라`, points: [
    { label: "다음 날 옴", value: `어제 ${act}하고 오늘 ${it} 옴`, applies: true, expected: "한 번 더 무료로 할 수 있다" },
    { label: "같은 날 옴", value: `오늘 ${act}하고 오늘 저녁에 ${it} 옴`, applies: true, open: true, expected: "무료인지 기록해 PM에게 확인한다" },
    { label: "이틀 뒤 옴", value: `그저께 ${act}하고 오늘 ${it} 옴`, applies: false, expected: "무료가 아니다" },
    { label: "무료로 한 뒤 또 옴", value: `무료로 한 다음 날 또 ${it} 옴`, applies: true, open: true, expected: "다시 무료인지 기록해 PM에게 확인한다" },
  ] };
}

/** "동전을 넣으면 3분 동안 물이 나온다" */
function runsPerCoin(text: string): Situations | undefined {
  const m = text.match(/^(동전|돈|카드)[을를] (?:넣으면|대면) (\d+)분 동안 ([가-힣]+)[이가] 나온다/);
  if (!m) return undefined;
  const [, coin, , what] = m;
  const n = Number(m[2]);
  return { axis: "경계값", note: `${n}분 동안 ${what}`, ask: `멈춤을 누르면 남은 시간도 멈추는지에 따라`, points: [
    { label: `${n - 1}분 59초`, value: `${josa(coin, "을", "를")} 넣고 ${n - 1}분 59초`, applies: true, expected: `${josa(what, "이", "가")} 나온다` },
    { label: `${n}분 1초`, value: `${josa(coin, "을", "를")} 넣고 ${n}분 1초`, applies: false, expected: `${josa(what, "이", "가")} 멈춘다` },
    { label: "도중에 더 넣음", value: `1분이 남았을 때 ${josa(coin, "을", "를")} 더 넣음`, applies: true, expected: `끊기지 않고 ${n + 1}분 남는다` },
    { label: "나오지 않음", value: `${josa(coin, "을", "를")} 넣었는데 ${josa(what, "이", "가")} 나오지 않음`, applies: true, open: true, expected: "돌려받는 방법이 보이는지 기록해 PM에게 확인한다" },
  ] };
}

/** "세차 전에 차의 흠집을 사진으로 남긴다" */
function photoBefore(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+) 전에 ([가-힣 ]+?)[을를] 사진으로 (?:남긴다|찍는다|찍어 둔다)/);
  if (!m) return undefined;
  const [, act, what] = m;
  return { axis: "정상", note: `${act} 전 ${what} 사진`, ask: `손님도 사진을 보고 맞다고 눌러야 하는지에 따라`, points: [
    { label: "사진을 찍음", value: `${act} 전에 ${what} 사진 3장을 찍음`, applies: true, expected: "찍은 시각과 함께 예약에 남는다" },
    { label: "사진 없이 시작", value: `사진을 찍지 않고 ${josa(act, "을", "를")} 시작`, applies: true, open: true, expected: "막는지, 넘어갈 수 있는지 기록해 PM에게 확인한다" },
    { label: "끝난 뒤 다툼", value: "손님이 없던 흠집이 생겼다고 함", applies: true, expected: "먼저 찍은 사진을 찾아 견줄 수 있다" },
    { label: "나중에 지움", value: "직원이 찍은 사진을 지우려 함", applies: true, open: true, expected: "지울 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "한 게임은 한 사람이 10번 던진다" */
function throwsPerGame(text: string): Situations | undefined {
  const m = text.match(/^한 (게임|경기)[은는] 한 사람이 (\d+)번(?:씩)? ([가-힣]+다)/);
  if (!m) return undefined;
  const game = m[1];
  const n = Number(m[2]);
  return { axis: "경계값", note: `한 ${game}에 ${n}번`, ask: `도중에 그만두면 돈을 돌려주는지에 따라`, points: [
    { label: `${n - 1}번`, value: `${n - 1}번까지 함`, applies: true, expected: "아직 끝나지 않고 다음 차례가 있다" },
    { label: `${n}번`, value: `${n}번째까지 함`, applies: true, expected: `그 사람의 ${josa(game, "이", "가")} 끝난다` },
    { label: "두 사람", value: "두 사람이 번갈아 함", applies: true, expected: `한 사람이 ${n}번을 채워도 다른 사람은 이어서 할 수 있다` },
    { label: "건너뜀", value: "한 사람이 차례를 건너뜀", applies: true, open: true, expected: "그 차례를 다시 할 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "레인이 다 차면 대기 번호를 준다" */
function queueIfFull(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] 다 차면 대기 번호를 (?:준다|나눠 준다|받는다)/);
  if (!m) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `${josa(what, "이", "가")} 다 차면 대기 번호`, ask: `일행이 여럿이면 번호를 하나만 받는지에 따라`, points: [
    { label: "하나 남음", value: `${josa(what, "이", "가")} 하나 남음`, applies: false, expected: "번호를 받지 않고 바로 쓸 수 있다" },
    { label: "다 참", value: `${josa(what, "이", "가")} 모두 참`, applies: true, expected: "대기 번호와 앞에 몇 팀이 있는지 보인다" },
    { label: "앞사람이 그만둠", value: "앞의 한 팀이 대기를 취소", applies: true, expected: "내 앞의 수가 하나 줄어든다" },
    { label: "두 번 받음", value: "같은 사람이 번호를 또 받으려 함", applies: true, open: true, expected: "막는지 기록해 PM에게 확인한다" },
  ] };
}

/** "대기 순서가 되면 5분 안에 와야 한다" */
function comeInTime(text: string): Situations | undefined {
  const m = text.match(/^(?:대기 )?(?:순서|차례)가 되면 (\d+)분 안에 (?:와야|들어와야|도착해야) 한다/);
  if (!m) return undefined;
  const n = Number(m[1]);
  return { axis: "경계값", note: `순서가 되면 ${n}분 안에`, ask: `늦으면 순서가 사라지는지 뒤로 밀리는지, 언제부터 ${n}분을 세는지에 따라`, points: [
    { label: `${n - 1}분 59초`, value: `부른 지 ${n - 1}분 59초에 옴`, applies: true, expected: "들어갈 수 있다" },
    { label: `${n}분 1초`, value: `부른 지 ${n}분 1초에 옴`, applies: false, expected: "다음 사람에게 넘어갔음을 알 수 있다" },
    { label: "알림을 못 봄", value: "앱 알림을 꺼 둔 사람의 순서가 됨", applies: true, open: true, expected: "다른 방법으로도 알리는지 기록해 PM에게 확인한다" },
    { label: "미리 와 있음", value: "부르기 전에 와서 기다림", applies: true, expected: "부르면 바로 들어갈 수 있다" },
  ] };
}

/** "신발은 크기를 골라 빌린다" */
function lendBySize(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (?:크기|치수|사이즈)를 골라(?:서)? 빌린다/);
  if (!m) return undefined;
  const what = m[1];
  return { axis: "정상", note: `크기를 골라 ${what} 빌리기`, ask: `맞지 않으면 바꿔 주는지에 따라`, points: [
    { label: "있는 크기", value: "남아 있는 크기를 고름", applies: true, expected: "빌릴 수 있고 그 크기의 남은 수가 하나 준다" },
    { label: "없는 크기", value: "모두 나간 크기를 고름", applies: false, expected: "고를 수 없고 없다고 보인다" },
    { label: "마지막 하나", value: "남은 하나를 두 사람이 거의 동시에 고름", applies: true, expected: "한 사람만 빌릴 수 있다" },
    { label: "돌려줌", value: `빌린 ${josa(what, "을", "를")} 돌려줌`, applies: true, expected: "남은 수가 하나 는다" },
  ] };
}

/** "점수는 던질 때마다 저절로 적힌다" */
function countedByItself(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] ([가-힣]+) 때마다 (?:저절로|자동으로) (?:적힌다|기록된다|더해진다)/);
  if (!m) return undefined;
  const [, what, act] = m;
  return { axis: "정상", note: `${act} 때마다 ${what}`, points: [
    { label: "한 번", value: "한 번 일어남", applies: true, expected: `바로 ${josa(what, "이", "가")} 바뀐다` },
    { label: "잇따라", value: "짧은 사이에 두 번 일어남", applies: true, expected: "두 번 모두 적히고 하나도 빠지지 않는다" },
    { label: "차례가 아닌 사람", value: "차례가 아닌 사람이 함", applies: true, open: true, expected: `누구의 ${josa(what, "으로", "로")} 적히는지 기록해 PM에게 확인한다` },
    { label: "인터넷이 끊김", value: "끊겼다가 1분 뒤 이어짐", applies: true, expected: "끊긴 동안의 것도 빠지지 않는다" },
  ] };
}

/** "점수가 잘못 적히면 직접 고칠 수 있다" */
function fixIfWrong(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] 잘못 (?:적히면|기록되면|들어가면) (?:직접|손으로) 고칠 수 있다/);
  if (!m) return undefined;
  const what = m[1];
  return { axis: "정상", note: `잘못 적힌 ${what} 고치기`, ask: `함께 하는 사람이 모두 알 수 있게 하는지에 따라`, points: [
    { label: "고침", value: `${josa(what, "을", "를")} 고침`, applies: true, expected: "고친 값이 보이고 모두 더한 값도 다시 셈한다" },
    { label: "있을 수 없는 값", value: `가장 높은 값보다 1 큰 ${josa(what, "을", "를")} 적음`, applies: false, expected: "저장되지 않고 이유를 알 수 있다" },
    { label: "끝난 뒤", value: "이미 끝난 것을 고침", applies: true, open: true, expected: "고칠 수 있는지 기록해 PM에게 확인한다" },
    { label: "누가 고쳤는지", value: "다른 사람의 것을 고침", applies: true, open: true, expected: "누가 언제 고쳤는지 남는지 기록해 PM에게 확인한다" },
  ] };
}

/** "한 달 동안 가장 높은 점수를 벽에 건다" */
function bestInMonth(text: string): Situations | undefined {
  const m = text.match(/^(한 달|일주일|하루) 동안 가장 (높은|빠른|긴) ([가-힣]+)[을를] (?:벽에 건다|첫 화면에 보여 준다|게시한다|보여 준다)/);
  if (!m) return undefined;
  const [, span, how, what] = m;
  return { axis: "경계값", note: `${span} 동안 가장 ${how} ${what}`, ask: `${josa(span, "이", "가")} 1일부터인지 오늘부터 거꾸로인지, 이름을 그대로 보여 주는지에 따라`, points: [
    { label: "새로 1위", value: `지금까지보다 ${how} ${josa(what, "이", "가")} 나옴`, applies: true, expected: "바뀐다" },
    { label: "같은 값", value: `1위와 똑같은 ${josa(what, "이", "가")} 나옴`, applies: true, open: true, expected: "함께 보이는지, 먼저 낸 사람만인지 기록해 PM에게 확인한다" },
    { label: "기간이 바뀜", value: `새 기간이 시작됨`, applies: true, expected: "지난 기간의 것이 새 기간에 섞이지 않는다" },
    { label: "아무도 없음", value: "새 기간에 아직 아무도 하지 않음", applies: true, expected: "빈 화면이나 오류가 아니라 아직 없다고 보인다" },
  ] };
}

/** "저녁 6시가 지나면 한 게임에 5,000원이다" */
function priceAfterHour(text: string): Situations | undefined {
  const m = text.match(/^(?:저녁|오후|밤) (\d{1,2})시(?:가|를) (?:지나면|넘으면) 한 ([가-힣]+)에 ([\d,]+)원이다/);
  if (!m) return undefined;
  const [h, what, fee] = [(Number(m[1]) % 12) + 12, m[2], m[3]];
  return { axis: "경계값", note: `${h}:00 지나면 ${fee}원`, ask: `시작한 때로 셈하는지 끝난 때로 셈하는지에 따라`, points: [
    { label: `${h - 1}:59`, value: `${h - 1}:59에 시작`, applies: false, expected: "낮 요금이다" },
    { label: `${h}:01`, value: `${h}:01에 시작`, applies: true, expected: `${fee}원이다` },
    { label: `${h}:00 정각`, value: `${h}:00에 시작`, applies: true, open: true, expected: "어느 요금인지 기록해 PM에게 확인한다" },
    { label: "걸쳐서 함", value: `${h - 1}:50에 시작해 ${h}:20에 끝남`, applies: true, open: true, expected: "어느 요금인지 기록해 PM에게 확인한다" },
  ] };
}

/** "공이 돌아오지 않으면 게임 시간을 멈춘다" */
function stopClockIf(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] (돌아오지 않으면|나오지 않으면|멈추면|고장 나면) ([가-힣]+) 시간을 멈춘다/);
  if (!m) return undefined;
  const [, what, when, game] = m;
  return { axis: "정상", note: `${josa(what, "이", "가")} ${when} 시간 멈춤`, ask: `누가 멈추고, 멈춘 만큼 뒤 예약이 밀리면 어떻게 하는지에 따라`, points: [
    { label: "멈춤", value: `20분 남았을 때 시간을 멈추고 5분이 지남`, applies: true, expected: "고친 뒤에도 20분이 남아 있다" },
    { label: "다시 됨", value: "고쳐진 뒤", applies: true, expected: "멈췄던 때부터 이어서 줄어든다" },
    { label: "멈춘 채 나감", value: "멈춘 상태에서 손님이 나감", applies: true, open: true, expected: `${game} 값을 어떻게 셈하는지 기록해 PM에게 확인한다` },
    { label: "잇따라 두 번", value: "고친 지 1분 뒤 또 멈춤", applies: true, expected: "두 번 멈춘 시간이 모두 빠진다" },
  ] };
}

/** "수업은 한 달에 여덟 번이다" */
function timesInMonth(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] 한 달에 (네|여덟|열두|\d+) ?번이다/);
  if (!m) return undefined;
  const what = m[1];
  const n = ({ 네: 4, 여덟: 8, 열두: 12 } as Record<string, number>)[m[2]] ?? Number(m[2]);
  return { axis: "경계값", note: `한 달 ${what} ${n}번`, ask: `한 달이 다섯 주이거나 달 가운데에 들어오면 몇 번인지에 따라`, points: [
    { label: "네 주인 달", value: `2월처럼 네 주인 달의 ${what} 수를 셈`, applies: true, expected: `${n}번이다` },
    { label: "다섯 주인 달", value: `같은 요일이 다섯 번 있는 달의 ${what} 수를 셈`, applies: true, open: true, expected: `${n}번에서 멈추는지, 더 하는지 기록해 PM에게 확인한다` },
    { label: "달 가운데에 들어옴", value: "15일에 처음 옴", applies: true, open: true, expected: "몇 번이고 얼마를 내는지 기록해 PM에게 확인한다" },
    { label: "쉬는 날과 겹침", value: `공휴일과 겹친 ${what}이 있음`, applies: true, open: true, expected: "다른 날로 옮기는지 기록해 PM에게 확인한다" },
  ] };
}

/** "빠진 수업은 다음 달까지 보강할 수 있다" */
function makeUpByNextMonth(text: string): Situations | undefined {
  const m = text.match(/^빠진 ([가-힣]+)[은는] 다음 달까지 (?:보강할|채울|다시 들을) 수 있다/);
  if (!m) return undefined;
  const what = m[1];
  return { axis: "경계값", note: `빠진 ${what} 다음 달까지 보강`, ask: `보강마저 빠지면 어떻게 하고, 남은 채 그만두면 돈을 돌려주는지에 따라`, points: [
    { label: "다음 달 마지막 날", value: "3월 5일에 빠지고 4월 30일에 보강", applies: true, expected: "할 수 있다" },
    { label: "그다음 달 1일", value: "3월 5일에 빠지고 5월 1일에 보강", applies: false, expected: "할 수 없고 기한이 지났음을 알 수 있다" },
    { label: "달 끝에 빠짐", value: "3월 31일에 빠지고 4월 30일에 보강", applies: true, expected: "할 수 있다" },
    { label: "자리가 없음", value: "보강할 반이 모두 참", applies: false, expected: "고를 수 없고 다른 날을 볼 수 있다" },
  ] };
}

/** "재료비는 수업료와 따로 받는다" */
function chargedApart(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] ([가-힣]+)[와과] 따로 (?:받는다|낸다|계산한다)/);
  if (!m) return undefined;
  const [, extra, main] = m;
  return { axis: "정상", note: `${josa(extra, "을", "를")} 따로`, ask: `언제 내고, 쓰지 않은 ${josa(extra, "을", "를")} 돌려주는지에 따라`, points: [
    { label: "둘 다 냄", value: `${main} 100,000원, ${extra} 20,000원`, applies: true, expected: "두 가지가 나뉘어 보이고 모두 120,000원이다" },
    { label: `${main}만 냄`, value: `${josa(main, "을", "를")} 내고 ${josa(extra, "은", "는")} 내지 않음`, applies: true, expected: `${josa(extra, "이", "가")} 남았다고 보인다` },
    { label: "깎아 주는 사람", value: `${josa(main, "을", "를")} 20% 깎아 주는 사람`, applies: true, open: true, expected: `${extra}도 깎는지 기록해 PM에게 확인한다` },
    { label: "영수증", value: "영수증을 봄", applies: true, expected: "두 가지가 따로 적힌다" },
  ] };
}

/** "물감이 떨어지면 선생님에게 알림이 간다" */
function alertWhenOut(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] 떨어지면 ([가-힣]+)에게 (?:알림이 간다|알린다|알려 준다|알림을 보낸다)/);
  if (!m) return undefined;
  const [, what, who] = m;
  return { axis: "경계값", note: `${josa(what, "이", "가")} 떨어지면 알림`, ask: `몇 개가 남았을 때 알리는지에 따라`, points: [
    { label: "하나 남음", value: `${josa(what, "이", "가")} 1개 남음`, applies: true, open: true, expected: "알리는지 기록해 PM에게 확인한다" },
    { label: "다 떨어짐", value: `마지막 ${josa(what, "을", "를")} 씀`, applies: true, expected: `무엇이 떨어졌는지 ${who}에게 알린다` },
    { label: "그대로 둠", value: "떨어진 채 하루가 지남", applies: true, expected: "같은 알림이 끝없이 되풀이되지 않는다" },
    { label: "채워 넣음", value: `${josa(what, "을", "를")} 채워 넣은 뒤 다시 다 씀`, applies: true, expected: "다시 알린다" },
  ] };
}

/** "아이가 그린 그림을 부모에게 사진으로 보낸다" */
function sendWorkPhoto(text: string): Situations | undefined {
  const m = text.match(/^아이가 ([가-힣]+) ([가-힣]+)[을를] (부모|보호자)에게 사진으로 보낸다/);
  if (!m) return undefined;
  const [, made, what, who] = m;
  return { axis: "정상", note: `${josa(what, "을", "를")} 사진으로 보내기`, ask: `부모가 따로 사는 집은 누구에게 보내는지에 따라`, points: [
    { label: "보냄", value: `한 아이가 ${made} ${josa(what, "을", "를")} 보냄`, applies: true, expected: `그 아이의 ${who}에게만 간다` },
    { label: "이름이 같은 아이", value: "이름이 같은 두 아이가 있음", applies: true, expected: "보내기 전에 누구인지 가려서 고를 수 있다" },
    { label: "형제", value: "형제 두 명의 것을 함께 보냄", applies: true, expected: "누구의 것인지 알 수 있다" },
    { label: "잘못 보냄", value: "다른 아이의 것을 보냄", applies: true, open: true, expected: "거둘 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "작품은 반년 동안 보관한 뒤 돌려준다" */
function keepThenReturn(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (반년|한 달|1년|\d+개월) 동안 보관한 뒤 돌려준다/);
  if (!m) return undefined;
  const [, what, span] = m;
  return { axis: "경계값", note: `${what} ${span} 보관 뒤 돌려주기`, ask: `찾아가지 않으면 버리는지, 그 전에 달라고 하면 주는지에 따라`, points: [
    { label: "아직 지나지 않음", value: `맡긴 지 ${josa(span, "이", "가")} 되기 하루 전`, applies: false, expected: "보관하는 것으로 보인다" },
    { label: "지남", value: `맡긴 지 ${josa(span, "이", "가")} 됨`, applies: true, expected: "찾아가라고 알린다" },
    { label: "그만둔 아이", value: `${josa(span, "이", "가")} 되기 전에 그만둠`, applies: true, open: true, expected: "그때 돌려주는지 기록해 PM에게 확인한다" },
    { label: "돌려준 뒤", value: "돌려준 것으로 표시", applies: true, expected: "언제 누가 받았는지 남는다" },
  ] };
}

/** "다른 아이의 얼굴이 나온 사진은 올리지 않는다" */
function noOthersFace(text: string): Situations | undefined {
  const m = text.match(/^다른 (아이|사람|학생)의 얼굴이 나온 사진은 (?:올리지|보내지|쓰지) 않는다/);
  if (!m) return undefined;
  const who = m[1];
  return { axis: "정상", note: `다른 ${who} 얼굴이 나온 사진 막기`, ask: `올리는 사람이 직접 보고 거르는지 앱이 찾아 주는지, 얼굴을 가리면 되는지에 따라`, points: [
    { label: "혼자 나온 사진", value: `그 ${who}만 나온 사진`, applies: true, expected: "올릴 수 있다" },
    { label: "뒤에 작게 나옴", value: `뒤에 다른 ${who}의 얼굴이 작게 나온 사진`, applies: false, expected: "올라가지 않거나 올리기 전에 알려 준다" },
    { label: "얼굴을 가림", value: `다른 ${who}의 얼굴을 가린 사진`, applies: true, open: true, expected: "올릴 수 있는지 기록해 PM에게 확인한다" },
    { label: "이미 올라감", value: "잘못 올린 사진을 지움", applies: true, expected: "받은 사람의 화면에서도 사라진다" },
  ] };
}

/** "아이가 학원에 오면 부모에게 문자가 간다" */
function textOnArrive(text: string): Situations | undefined {
  const m = text.match(/^(?:아이|학생)[가이] ([가-힣]+)에 (?:오면|도착하면|들어오면) (부모|보호자)에게 (?:문자|알림)[이가] 간다/);
  if (!m) return undefined;
  const [, place, who] = m;
  return { axis: "정상", note: `${place}에 오면 ${who}에게 알림`, ask: `아이가 온 것을 무엇으로 알고, 오지 않아도 알리는지에 따라`, points: [
    { label: "옴", value: `${place}에 들어옴`, applies: true, expected: `${who}에게 온 시각이 한 번 간다` },
    { label: "나갔다 다시 옴", value: "물을 사러 나갔다 5분 뒤 돌아옴", applies: true, open: true, expected: "또 가는지 기록해 PM에게 확인한다" },
    { label: "오지 않음", value: "시작하고 10분이 지나도 오지 않음", applies: true, open: true, expected: "알리는지 기록해 PM에게 확인한다" },
    { label: "번호가 바뀜", value: `${josa(who, "이", "가")} 전화번호를 바꾼 뒤 옴`, applies: true, expected: "새 번호로 가고 옛 번호로는 가지 않는다" },
  ] };
}

/** "데리러 올 사람이 바뀌면 미리 적어야 한다" */
function pickupChanges(text: string): Situations | undefined {
  if (!/^데리러 (?:올|오는) 사람이 바뀌면 미리 (?:적어야|알려야|등록해야) 한다/.test(text)) return undefined;
  return { axis: "정상", note: "데리러 올 사람 바꾸기", ask: `언제까지 적고, 온 사람이 맞는지 무엇으로 확인하는지에 따라`, points: [
    { label: "미리 적음", value: "오늘 데리러 올 사람을 할머니로 바꿈", applies: true, expected: "선생님 화면에 바뀐 사람이 보인다" },
    { label: "적지 않은 사람이 옴", value: "적지 않은 사람이 데리러 옴", applies: false, expected: "아이를 보내지 않고 부모에게 확인할 수 있다" },
    { label: "하루만 바꿈", value: "오늘만 바꾸고 다음 날이 됨", applies: true, expected: "원래 사람으로 돌아온다" },
    { label: "부모가 아닌 사람이 바꿈", value: "적힌 부모가 아닌 계정으로 바꾸려 함", applies: false, expected: "바꿀 수 없다" },
  ] };
}

/** "수업이 끝나고 20분이 지나도 데리러 오지 않으면 전화한다" */
function callIfNotPicked(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] 끝나고 (\d+)분이 지나도 데리러 오지 않으면 (?:부모에게 )?(?:전화한다|전화를 건다|연락한다)/);
  if (!m) return undefined;
  const [what, n] = [m[1], Number(m[2])];
  return { axis: "경계값", note: `${n}분이 지나도 오지 않으면 전화`, ask: `전화를 받지 않으면 다음에 누구에게 거는지에 따라`, points: [
    { label: `${n - 1}분`, value: `${josa(what, "이", "가")} 끝난 지 ${n - 1}분`, applies: false, expected: "아직 전화할 때가 아니다" },
    { label: `${n + 1}분`, value: `${josa(what, "이", "가")} 끝난 지 ${n + 1}분`, applies: true, expected: "전화할 아이로 보인다" },
    { label: "이미 데려감", value: `${n - 5}분에 데려감`, applies: false, expected: "전화할 아이로 보이지 않는다" },
    { label: "받지 않음", value: "세 번 걸어도 받지 않음", applies: true, open: true, expected: "다음에 무엇을 하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "참가 신청은 대회 한 달 전에 마감한다" */
function closeBeforeEvent(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (대회|행사|시험|공연) (한 달|일주일|2주|보름) 전에 마감한다/);
  if (!m) return undefined;
  const [, what, event, span] = m;
  return { axis: "경계값", note: `${what} ${event} ${span} 전 마감`, ask: `마감하는 날 몇 시까지 받고, 자리가 남으면 더 받는지에 따라`, points: [
    { label: "마감 전날", value: `마감하는 날의 하루 전`, applies: true, expected: "신청할 수 있다" },
    { label: "마감 다음 날", value: `마감하는 날의 하루 뒤`, applies: false, expected: "신청할 수 없고 마감되었다고 보인다" },
    { label: "적는 사이에 마감", value: "마감 1분 전에 열고 마감 1분 뒤에 신청", applies: false, expected: "신청되지 않고 이유를 알 수 있다" },
    { label: "돈을 내지 않음", value: "마감 전에 신청하고 돈은 마감 뒤에 냄", applies: true, open: true, expected: "받아 주는지 기록해 PM에게 확인한다" },
  ] };
}

/** "종목은 5km, 10km, 하프, 풀 중에서 하나만 고른다" */
function pickOnlyOne(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] ([^,]+(?:, ?[^,]+)+) 중(?:에서|에) 하나만 (?:고른다|고를 수 있다|선택한다)/);
  if (!m) return undefined;
  const what = m[1];
  const list = m[2].split(/, ?/).map((x) => x.trim());
  return { axis: "정상", note: `${what} 하나만 고르기`, points: [
    { label: "하나씩", value: `${josa(list.join(", "), "을", "를")} 차례로 고름`, applies: true, expected: "마지막에 고른 하나만 남는다" },
    { label: "둘", value: `${list[0]}, ${list[1]} 두 가지를 함께 고르려 함`, applies: false, expected: "하나만 고를 수 있다" },
    { label: "고르지 않음", value: "아무것도 고르지 않고 신청", applies: false, expected: `${josa(what, "을", "를")} 고르라고 알려 준다` },
    { label: "자리가 참", value: `${list[list.length - 1]}만 자리가 모두 참`, applies: true, expected: "그것만 고를 수 없고 나머지는 고를 수 있다" },
  ] };
}

/** "신청한 뒤에는 종목을 한 번만 바꿀 수 있다" */
function switchOnceAfter(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)한 뒤에는 ([가-힣 ]+?)[을를] (?:한 번|1번|1회)만 바꿀 수 있다/);
  if (!m) return undefined;
  const [, act, what] = m;
  return { axis: "경계값", note: `${act}한 뒤 ${what} 한 번 바꾸기`, ask: `값이 다르면 더 내거나 돌려받는지, 언제까지 바꿀 수 있는지에 따라`, points: [
    { label: "첫 번째", value: `${josa(what, "을", "를")} 처음 바꿈`, applies: true, expected: "바뀌고 이제 더 바꿀 수 없다고 알려 준다" },
    { label: "두 번째", value: `한 번 바꾼 ${josa(what, "을", "를")} 또 바꿈`, applies: false, expected: "바뀌지 않고 이유를 알 수 있다" },
    { label: "같은 것으로", value: "지금과 같은 것을 고름", applies: true, expected: "한 번으로 세지 않는다" },
    { label: "하다가 그만둠", value: "바꾸기를 열고 저장하지 않음", applies: true, expected: "한 번으로 세지 않는다" },
  ] };
}

/** "티셔츠 크기는 신청할 때 고른다" */
function sizeWhenApply(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+) (?:크기|치수|사이즈)[는은] ([가-힣]+)할 때 고른다/);
  if (!m) return undefined;
  const [, what, act] = m;
  return { axis: "정상", note: `${act}할 때 ${what} 크기 고르기`, ask: `나중에 바꿀 수 있는지, 실제 치수를 보여 주는지에 따라`, points: [
    { label: "고름", value: `크기를 고르고 ${act}`, applies: true, expected: `${act} 내역에 고른 크기가 보인다` },
    { label: "고르지 않음", value: `크기를 고르지 않고 ${act}`, applies: false, expected: "크기를 고르라고 알려 준다" },
    { label: "없는 크기", value: "다 떨어진 크기", applies: false, expected: "고를 수 없고 없다고 보인다" },
    { label: "여러 명", value: `한 사람이 세 명을 함께 ${act}`, applies: true, expected: "사람마다 따로 고를 수 있다" },
  ] };
}

/** "번호표는 대회 일주일 전에 집으로 보낸다" */
function mailBefore(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] ([가-힣]+) (일주일|2주|한 달|\d+일) 전에 (?:집으로|우편으로|택배로) 보낸다/);
  if (!m) return undefined;
  const [, what, event, span] = m;
  return { axis: "정상", note: `${event} ${span} 전 ${what} 보내기`, ask: `집에 닿지 않으면 어디서 받는지에 따라`, points: [
    { label: "보냄", value: `${event} ${span} 전이 됨`, applies: true, expected: "보냈다는 것과 어디쯤 왔는지 알 수 있다" },
    { label: "보내기 전에 주소를 바꿈", value: "보내기 하루 전에 주소를 바꿈", applies: true, expected: "새 주소로 간다" },
    { label: "보낸 뒤에 주소를 바꿈", value: "보낸 다음 날 주소를 바꿈", applies: true, open: true, expected: "이미 보냈다고 알려 주는지 기록해 PM에게 확인한다" },
    { label: "취소한 사람", value: "보내기 전에 취소함", applies: false, expected: "보내지 않는다" },
  ] };
}

/** "번호표를 잃어버리면 당일 아침에 다시 준다" */
function giveAgainIfLost(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[을를] 잃어버리면 (?:당일(?: 아침)?에 |현장에서 )?다시 (?:준다|발급한다|만들어 준다)/);
  if (!m) return undefined;
  const what = m[1];
  return { axis: "정상", note: `잃어버린 ${what} 다시 주기`, ask: `돈을 받는지, 본인인지 무엇으로 확인하는지에 따라`, points: [
    { label: "다시 받음", value: `${josa(what, "을", "를")} 다시 받음`, applies: true, expected: "다시 준 것이 기록에 남는다" },
    { label: "찾음", value: `다시 받은 뒤 처음 ${josa(what, "을", "를")} 찾음`, applies: true, expected: "둘 가운데 하나만 쓸 수 있다" },
    { label: "다른 사람이 받으려 함", value: "다른 사람의 이름을 대고 받으려 함", applies: false, expected: "본인인지 확인한 뒤에만 준다" },
    { label: "또 잃어버림", value: "다시 받은 것을 또 잃어버림", applies: true, open: true, expected: "또 주는지 기록해 PM에게 확인한다" },
  ] };
}

/** "5km마다 지나간 시각을 기록한다" */
function recordEachDistance(text: string): Situations | undefined {
  const m = text.match(/^(\d+) ?(km|m|킬로미터|미터)마다 (?:지나간|통과한) (?:시각|시간)[을를] (?:기록한다|남긴다|적는다)/i);
  if (!m) return undefined;
  const [n, unit] = [Number(m[1]), m[2]];
  return { axis: "경계값", note: `${n}${unit}마다 지나간 시각`, ask: `한 곳에서 기록이 빠지면 완주로 치는지에 따라`, points: [
    { label: "처음", value: `${n}${unit}를 지남`, applies: true, expected: "시각이 하나 남는다" },
    { label: "그다음", value: `${n * 2}${unit}를 지남`, applies: true, expected: "두 시각이 순서대로 남는다" },
    { label: "하나가 빠짐", value: `${n}${unit}는 찍히지 않고 ${n * 2}${unit}만 찍힘`, applies: true, expected: "빠진 곳이 빈 것으로 보이고 0초로 나오지 않는다" },
    { label: "두 번 찍힘", value: `${n}${unit}에서 잠깐 섰다가 두 번 찍힘`, applies: true, expected: "한 번만 센다" },
  ] };
}

/** "5시간 안에 들어오지 못하면 차를 타고 돌아온다" */
function timeLimitRide(text: string): Situations | undefined {
  const m = text.match(/^(\d+)시간 안에 (?:들어오지|도착하지|완주하지) 못하면 (?:차|버스)를 타고 돌아온다/);
  if (!m) return undefined;
  const n = Number(m[1]);
  return { axis: "경계값", note: `${n}시간 안에 들어오기`, ask: `모두가 출발한 때부터 세는지 그 사람이 출발선을 지난 때부터 세는지에 따라`, points: [
    { label: `${n - 1}시간 59분 59초`, value: `${n - 1}시간 59분 59초에 들어옴`, applies: true, expected: "완주로 기록된다" },
    { label: `${n}시간 1초`, value: `${n}시간 1초에 들어옴`, applies: false, expected: "완주로 기록되지 않는다" },
    { label: "늦게 출발함", value: `모두보다 10분 늦게 출발선을 지나 ${n}시간 5분에 들어옴`, applies: true, open: true, expected: "완주인지 기록해 PM에게 확인한다" },
    { label: "차를 탐", value: "차를 타고 결승선을 지남", applies: false, expected: "완주로 기록되지 않는다" },
  ] };
}

/** "완주하면 기록증을 내려받을 수 있다" */
function certAfterFinish(text: string): Situations | undefined {
  const m = text.match(/^(완주|수료|합격|이수)하면 ([가-힣]+증)[을를] (?:내려받을|받을|출력할) 수 있다/);
  if (!m) return undefined;
  const [, act, what] = m;
  return { axis: "정상", note: `${act}하면 ${what} 받기`, ask: `언제부터 언제까지 받을 수 있는지에 따라`, points: [
    { label: `${act}함`, value: `${act}한 사람`, applies: true, expected: "이름과 기록이 맞게 적힌 것을 받는다" },
    { label: `${act}하지 못함`, value: `${act}하지 못한 사람`, applies: false, expected: "받을 수 없고 이유를 알 수 있다" },
    { label: "긴 이름", value: "이름이 30자인 외국인", applies: true, expected: "이름이 잘리거나 겹치지 않는다" },
    { label: "기록이 고쳐짐", value: `${josa(what, "을", "를")} 받은 뒤 기록이 고쳐짐`, applies: true, expected: "다시 받으면 고친 기록이 적혀 있다" },
  ] };
}

/** "나이대별로 1등부터 3등까지 상을 준다" */
function prizeByGroup(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)별로 1등부터 (\d+)등까지 (?:상|상품|메달)[을를] (?:준다|나눠 준다)/);
  if (!m) return undefined;
  const [group, n] = [m[1], Number(m[2])];
  return { axis: "경계값", note: `${group}별 1~${n}등 상`, ask: `전체에서 상을 받은 사람도 또 받는지, 무엇을 기준으로 ${josa(group, "을", "를")} 나누는지에 따라`, points: [
    { label: `${n}등`, value: `그 ${group}에서 ${n}등`, applies: true, expected: "상을 받는다" },
    { label: `${n + 1}등`, value: `그 ${group}에서 ${n + 1}등`, applies: false, expected: "상을 받지 않는다" },
    { label: `같은 ${n}등`, value: `기록이 똑같은 ${n}등이 두 명`, applies: true, open: true, expected: "둘 다 주는지 기록해 PM에게 확인한다" },
    { label: "사람이 모자람", value: `그 ${group}에 한 명뿐`, applies: true, expected: "한 명만 받고 나머지 자리는 비어 있다" },
  ] };
}

/** "여섯 명이 모이지 않으면 배가 뜨지 않는다" */
function needsPeople(text: string): Situations | undefined {
  const words = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];
  const m = text.match(/^(두|세|네|다섯|여섯|일곱|여덟|아홉|열|\d+) ?명이 모이지 않으면 ([가-힣]+)[이가] (?:뜨지|열리지|시작하지|출발하지) 않는다/);
  if (!m) return undefined;
  const n = words.indexOf(m[1]) > 0 ? words.indexOf(m[1]) : Number(m[1]);
  const what = m[2];
  return { axis: "경계값", note: `${n}명이 모이지 않으면`, ask: `언제까지 모인 수로 정하고, 돈은 언제 돌려주는지에 따라`, points: [
    { label: `${n - 1}명`, value: `${n - 1}명이 모임`, applies: false, expected: `${what} 취소와 이유를 모두에게 알린다` },
    { label: `${n}명`, value: `${n}명이 모임`, applies: true, expected: "예정대로 한다" },
    { label: "한 명이 취소", value: `${n}명이 모인 뒤 한 명이 취소`, applies: true, expected: "다시 모자란 것으로 보인다" },
    { label: "한 사람이 여러 명", value: `한 사람이 ${n}명을 예약`, applies: true, expected: `예약 1건이 아니라 사람 수 ${n}명으로 센다` },
  ] };
}

/** "바람이 세면 출항을 취소하고 모두 돌려준다" */
function cancelByWeather(text: string): Situations | undefined {
  const m = text.match(/^(바람이 세면|파도가 높으면|비가 많이 오면|눈이 많이 오면|날씨가 나쁘면) ([가-힣]+)[을를] 취소하고 (?:돈을 |요금을 )?(?:모두|전부|전액) 돌려준다/);
  if (!m) return undefined;
  const [, when, what] = m;
  return { axis: "정상", note: `${when} ${what} 취소`, ask: `얼마나 나빠야 하는지를 무엇으로 정하고, 언제까지 알리는지에 따라`, points: [
    { label: "취소됨", value: `${josa(what, "을", "를")} 취소함`, applies: true, expected: "예약한 모두에게 알리고 낸 돈을 모두 돌려준다" },
    { label: "깎아서 산 사람", value: "50,000원을 쿠폰으로 45,000원에 산 사람", applies: true, expected: "45,000원과 쿠폰을 돌려준다" },
    { label: "먼저 취소한 사람", value: "하루 전에 스스로 취소해 수수료를 낸 사람", applies: true, open: true, expected: "수수료도 돌려주는지 기록해 PM에게 확인한다" },
    { label: "하다가 나빠짐", value: "시작한 뒤에 날씨가 나빠져 돌아옴", applies: true, open: true, expected: "얼마를 돌려주는지 기록해 PM에게 확인한다" },
  ] };
}

/** "자리는 먼저 온 사람이 고른다" */
function firstComePicks(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] 먼저 온 사람(?:이|부터) 고른다/);
  if (!m) return undefined;
  const what = m[1];
  return { axis: "정상", note: `먼저 온 사람이 ${what} 고르기`, ask: `온 차례를 무엇으로 아는지에 따라`, points: [
    { label: "먼저 온 사람", value: "첫 번째로 온 사람", applies: true, expected: `모든 ${josa(what, "을", "를")} 고를 수 있다` },
    { label: "나중에 온 사람", value: `이미 고른 ${josa(what, "을", "를")} 고르려 함`, applies: false, expected: "고를 수 없고 이미 찼다고 보인다" },
    { label: "거의 동시에", value: `두 사람이 같은 ${josa(what, "을", "를")} 거의 동시에 고름`, applies: true, expected: "한 사람만 되고 다른 사람은 바로 알 수 있다" },
    { label: "바꿈", value: `고른 ${josa(what, "을", "를")} 다른 것으로 바꿈`, applies: true, expected: "처음 것은 다른 사람이 고를 수 있게 된다" },
  ] };
}

/** "배는 새벽 5시에 떠난다" */
function leavesAt(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (새벽|아침|오전|오후|저녁|밤) (\d{1,2})시에 (?:떠난다|출발한다)/);
  if (!m) return undefined;
  const what = m[1];
  const h = (Number(m[3]) % 12) + (["오후", "저녁", "밤"].includes(m[2]) ? 12 : 0);
  const at = (x: number, min: string) => String((x + 24) % 24).padStart(2, "0") + ":" + min;
  return { axis: "경계값", note: `${at(h, "00")}에 떠남`, ask: `몇 시까지 와야 하는지에 따라`, points: [
    { label: `${at(h - 1, "59")}`, value: `${at(h - 1, "59")}에 예약하려 함`, applies: true, open: true, expected: "받는지 기록해 PM에게 확인한다" },
    { label: `${at(h, "01")}`, value: `${at(h, "01")}에 오늘 것을 예약하려 함`, applies: false, expected: "예약할 수 없고 이미 떠났다고 보인다" },
    { label: "날짜", value: `전날 밤 11시에 ${josa(what, "을", "를")} 예약`, applies: true, expected: "몇 월 며칠인지 날짜와 요일이 함께 보인다" },
    { label: "시각이 바뀜", value: "떠나는 시각을 한 시간 늦춤", applies: true, expected: "이미 예약한 사람에게 알린다" },
  ] };
}

/** "구명조끼를 입지 않으면 태우지 않는다" */
function noRideWithout(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[을를] (입지|쓰지|매지|신지) 않으면 태우지 않는다/);
  if (!m) return undefined;
  const [, what, how] = m;
  const did = ({ 입지: "입음", 쓰지: "씀", 매지: "맴", 신지: "신음" } as Record<string, string>)[how];
  return { axis: "정상", note: `${josa(what, "을", "를")} ${how} 않으면`, ask: `누가 확인해 어디에 적는지, 몸에 맞는 크기가 없으면 어떻게 하는지에 따라`, points: [
    { label: `${did}`, value: `${josa(what, "을", "를")} ${did}`, applies: true, expected: "탈 수 있다" },
    { label: `${how} 않음`, value: `${josa(what, "을", "를")} ${how} 않음`, applies: false, expected: "탄 것으로 표시할 수 없다" },
    { label: "타고 나서 벗음", value: "탄 뒤에 벗음", applies: true, open: true, expected: "어떻게 하는지 기록해 PM에게 확인한다" },
    { label: "수가 모자람", value: `${what}보다 탈 사람이 한 명 많음`, applies: true, expected: "미리 알 수 있다" },
  ] };
}

/** "늦게 온 사람을 기다리지 않는다" */
function noWaitForLate(text: string): Situations | undefined {
  if (!/^늦게 온 (?:사람|손님)[은을]? 기다리지 않는다/.test(text)) return undefined;
  return { axis: "정상", note: "늦게 온 사람", ask: `늦으면 돈을 돌려주는지, 다른 날로 옮길 수 있는지에 따라`, points: [
    { label: "늦음", value: "떠난 지 1분 뒤에 옴", applies: true, expected: "타지 못한 것으로 남는다" },
    { label: "늦는다고 알림", value: "떠나기 전에 10분 늦는다고 연락", applies: true, open: true, expected: "어떻게 하는지 기록해 PM에게 확인한다" },
    { label: "일행 가운데 한 명", value: "세 명 가운데 한 명만 늦음", applies: true, expected: "온 두 명은 탄 것으로, 한 명만 타지 못한 것으로 남는다" },
    { label: "잘못 표시함", value: "탄 사람을 타지 못한 것으로 표시", applies: true, expected: "고칠 수 있다" },
  ] };
}

/** "낚싯대는 하루에 만 원에 빌려준다" */
function rentPerDay(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] 하루에? (만|[\d,]+) ?원에 빌려준다/);
  if (!m) return undefined;
  const what = m[1];
  const fee = m[2] === "만" ? 10000 : Number(m[2].replaceAll(",", ""));
  return { axis: "경계값", note: `${what} 하루 ${fee.toLocaleString("ko-KR")}원`, ask: `부러뜨리거나 잃어버리면 얼마를 내는지에 따라`, points: [
    { label: "하루", value: `${what} 1개를 하루`, applies: true, expected: `${fee.toLocaleString("ko-KR")}원이다` },
    { label: "두 개를 이틀", value: `${what} 2개를 이틀`, applies: true, expected: `${(fee * 4).toLocaleString("ko-KR")}원이다` },
    { label: "늦게 돌려줌", value: "다음 날 낮에 돌려줌", applies: true, open: true, expected: "하루를 더 받는지 기록해 PM에게 확인한다" },
    { label: "모두 나감", value: `남은 ${josa(what, "이", "가")} 없음`, applies: false, expected: "빌릴 수 없고 없다고 보인다" },
  ] };
}

/** "가장 큰 물고기를 잡은 사람에게 상품을 준다" */
function prizeForBiggest(text: string): Situations | undefined {
  const m = text.match(/^가장 (큰|많은|무거운|긴) ([가-힣]+)[을를] ([가-힣]+) 사람에게 (?:상품|상|선물)[을를] 준다/);
  if (!m) return undefined;
  const [, how, what] = m;
  return { axis: "경계값", note: `가장 ${how} ${what} 상품`, ask: `무엇으로 재고 누가 확인하는지에 따라`, points: [
    { label: "1등과 2등", value: `2등보다 조금 더 ${how} ${what}`, applies: true, expected: "1등 한 사람만 받는다" },
    { label: "똑같음", value: `똑같이 ${how} ${josa(what, "이", "가")} 둘`, applies: true, open: true, expected: "둘 다 주는지 기록해 PM에게 확인한다" },
    { label: "늦게 적음", value: "모두 끝난 뒤에 적음", applies: true, open: true, expected: "받아 주는지 기록해 PM에게 확인한다" },
    { label: "아무도 없음", value: "아무도 잡지 못함", applies: true, expected: "1등이 없다고 보이고 엉뚱한 사람이 나오지 않는다" },
  ] };
}

/** "가족사진은 일주일 전에 예약해야 한다" */
function bookDaysAhead(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (일주일|이틀|사흘|2주|한 달|\d+일) 전에 예약해야 한다/);
  if (!m) return undefined;
  const [, what, span] = m;
  return { axis: "경계값", note: `${what} ${span} 전 예약`, ask: `그날을 넘겨도 자리가 비어 있으면 받는지에 따라`, points: [
    { label: `${span} 전`, value: `찍을 날의 ${span} 전 23:59`, applies: true, expected: "예약할 수 있다" },
    { label: "하루 늦음", value: `찍을 날의 ${span} 전에서 하루 지난 00:00`, applies: false, expected: "그날은 고를 수 없고 언제부터 되는지 보인다" },
    { label: "날짜를 바꿈", value: `이미 한 예약을 ${josa(span, "이", "가")} 남지 않은 날로 바꾸려 함`, applies: false, expected: "바꿀 수 없고 이유를 알 수 있다" },
    { label: "다른 것", value: `${josa(what, "이", "가")} 아닌 것을 내일로 예약`, applies: true, expected: "이 규칙 때문에 막히지 않는다" },
  ] };
}

/** "한 팀에 한 시간씩 잡는다" */
function hourPerTeam(text: string): Situations | undefined {
  const m = text.match(/^한 (팀|사람|명|가족)(?:에|에게|당) (한 시간|두 시간|30분|\d+분|\d+시간)씩 (?:잡는다|준다|쓴다)/);
  if (!m) return undefined;
  const [, who, span] = m;
  const min = ({ "한 시간": 60, "두 시간": 120 } as Record<string, number>)[span] ?? (span.endsWith("시간") ? parseInt(span) * 60 : parseInt(span));
  const at = (x: number) => String(10 + Math.floor(x / 60)).padStart(2, "0") + ":" + String(x % 60).padStart(2, "0");
  return { axis: "경계값", note: `한 ${who}에 ${span}씩`, ask: `늦게 오면 그만큼 줄어드는지, 사이에 치우는 시간을 두는지에 따라`, points: [
    { label: "바로 다음", value: `10:00에 예약이 있을 때 ${at(min)}을 고름`, applies: true, expected: "예약할 수 있다" },
    { label: "겹침", value: `10:00에 예약이 있을 때 ${at(min - 1)}에 시작하려 함`, applies: false, expected: "고를 수 없다" },
    { label: "문 닫기 전", value: `닫기 ${min - 1}분 전에 시작하려 함`, applies: false, expected: "다 쓸 수 없는 시간은 고를 수 없다" },
    { label: "거의 동시에", value: `두 ${who}이 같은 시간을 거의 동시에 예약`, applies: true, expected: "하나만 된다" },
  ] };
}

/** "예약금을 내야 예약이 확정된다" */
function depositConfirms(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+금)[을를] (?:내야|입금해야|보내야) ([가-힣]+)[이가] 확정된다/);
  if (!m) return undefined;
  const [, pay, what] = m;
  return { axis: "정상", note: `${josa(pay, "을", "를")} 내야 ${what} 확정`, ask: `언제까지 내야 하고, 취소하면 돌려주는지에 따라`, points: [
    { label: "내지 않음", value: `${josa(pay, "을", "를")} 내지 않음`, applies: true, expected: "확정되지 않았고 얼마를 내야 하는지 보인다" },
    { label: "냄", value: `${josa(pay, "을", "를")} 냄`, applies: true, expected: "확정된 것으로 바뀌고 알림이 간다" },
    { label: "모자라게 냄", value: `${josa(pay, "을", "를")} 1,000원 모자라게 냄`, applies: true, expected: "확정되지 않고 모자란 돈을 알 수 있다" },
    { label: "내는 사이에 다른 사람이 확정", value: `같은 시간에 다른 사람이 먼저 ${josa(pay, "을", "를")} 냄`, applies: true, expected: "한 사람만 확정되고 늦은 사람은 돈을 돌려받는다" },
  ] };
}

/** "촬영 전날 문자를 보낸다" */
function textDayBefore(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+) (전날|하루 전)에? (문자|알림|메일|알림톡)[을를] 보낸다/);
  if (!m) return undefined;
  const [, what, , how] = m;
  return { axis: "정상", note: `${what} 전날 ${how}`, ask: `몇 시에 보내는지에 따라`, points: [
    { label: "전날", value: `${what} 하루 전이 됨`, applies: true, expected: "날짜, 시각, 장소가 적힌 것이 한 번 간다" },
    { label: "오늘 예약하고 내일", value: `보내는 시각이 지난 뒤 내일 ${josa(what, "을", "를")} 예약`, applies: true, open: true, expected: "바로 보내는지 기록해 PM에게 확인한다" },
    { label: "취소함", value: "그 전에 예약을 취소", applies: false, expected: "보내지 않는다" },
    { label: "날짜를 바꿈", value: "예약을 다음 주로 옮김", applies: true, expected: "옮긴 날의 전날에만 간다" },
  ] };
}

/** "찍은 사진 중에서 다섯 장을 고른다" */
function pickSome(text: string): Situations | undefined {
  const words = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];
  const m = text.match(/^([가-힣 ]+?) 중(?:에서|에) (두|세|네|다섯|여섯|일곱|여덟|아홉|열|\d+) ?(장|개|벌|곡|권)[을를] 고른다/);
  if (!m) return undefined;
  const [, from, , unit] = m;
  const n = words.indexOf(m[2]) > 0 ? words.indexOf(m[2]) : Number(m[2]);
  return { axis: "경계값", note: `${n}${unit} 고르기`, ask: `돈을 더 내면 더 고를 수 있는지, 언제까지 골라야 하는지에 따라`, points: [
    { label: `${n - 1}${unit}`, value: `${n - 1}${unit}만 고르고 마치려 함`, applies: false, expected: `1${josa(unit, "을", "를")} 더 골라야 한다고 알려 준다` },
    { label: `${n}${unit}`, value: `${n}${josa(unit, "을", "를")} 고름`, applies: true, expected: "마칠 수 있다" },
    { label: `${n + 1}${unit}`, value: `${n}${josa(unit, "을", "를")} 고른 뒤 하나 더 고르려 함`, applies: false, expected: `${n}${unit}까지라고 알려 주고 먼저 고른 것은 그대로다` },
    { label: "도중에 나감", value: "두 개만 고르고 앱을 끔", applies: true, expected: "다시 열면 고르던 것이 남아 있다" },
  ] };
}

/** "고르지 않은 사진은 한 달 뒤에 지운다" */
function deleteAfter(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+지 않은) ([가-힣]+)[은는] (한 달|일주일|2주|1년|\d+일) 뒤에 (?:지운다|삭제한다|버린다)/);
  if (!m) return undefined;
  const [, which, what, span] = m;
  return { axis: "경계값", note: `${which} ${what} ${span} 뒤 지우기`, ask: `무엇을 한 날부터 세고, 지우기 전에 알리는지에 따라`, points: [
    { label: "하루 전", value: `${josa(span, "이", "가")} 되기 하루 전`, applies: true, expected: "아직 볼 수 있다" },
    { label: "하루 뒤", value: `${josa(span, "이", "가")} 되고 하루 뒤`, applies: false, expected: "볼 수 없고 받아 둔 주소로도 열리지 않는다" },
    { label: "남겨야 할 것", value: `같은 날 고른 ${what}`, applies: true, expected: "지워지지 않는다" },
    { label: "늦게 고름", value: `${josa(span, "이", "가")} 되기 하루 전에 고름`, applies: true, expected: "지워지지 않는다" },
  ] };
}

/** "사진관이 내 사진을 홍보에 쓰려면 허락을 받아야 한다" */
function askToPromote(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] (?:내|손님|고객의?|찍은) ([가-힣]+)[을를] ([가-힣]+)에 쓰려면 (?:허락|동의)[을를] 받아야 한다/);
  if (!m) return undefined;
  const [, , what, use] = m;
  return { axis: "정상", note: `${josa(what, "을", "를")} ${use}에 쓰는 허락`, ask: `어디에 언제까지 쓰는지를 함께 알리는지에 따라`, points: [
    { label: "허락하지 않음", value: "처음 그대로 둠", applies: false, expected: `${use}에 쓸 수 없고, 다른 일은 똑같이 할 수 있다` },
    { label: "허락함", value: "허락함", applies: true, expected: "언제 무엇을 허락했는지 남는다" },
    { label: "거둠", value: `${use}에 쓰는 중에 허락을 거둠`, applies: true, expected: "더 쓰지 않는다" },
    { label: "여러 명이 나옴", value: `두 명이 나온 ${what}에서 한 명만 허락`, applies: true, open: true, expected: "쓸 수 있는지 기록해 PM에게 확인한다" },
  ] };
}

/** "필기시험에 붙어야 기능 수업을 들을 수 있다" */
function passBeforeClass(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+시험|시험)에 (?:붙어야|합격해야|통과해야) ([가-힣 ]+?)[을를] (들을|신청할|볼|받을) 수 있다/);
  if (!m) return undefined;
  const [, test, next, act] = m;
  return { axis: "정상", note: `${test}에 붙은 뒤 ${next}`, ask: `다른 곳에서 붙은 것도 인정하는지, 합격이 언제까지 이어지는지에 따라`, points: [
    { label: "아직 보지 않음", value: `${josa(test, "을", "를")} 보지 않음`, applies: false, expected: `${josa(next, "을", "를")} ${act} 수 없고 무엇을 먼저 해야 하는지 보인다` },
    { label: "떨어짐", value: `${test}에 떨어짐`, applies: false, expected: `${josa(next, "을", "를")} ${act} 수 없다` },
    { label: "붙음", value: `${test}에 붙음`, applies: true, expected: `${josa(next, "을", "를")} ${act} 수 있다` },
    { label: "합격이 취소됨", value: `붙은 뒤 합격이 취소됨`, applies: true, open: true, expected: `이미 신청한 ${josa(next, "을", "를")} 어떻게 하는지 기록해 PM에게 확인한다` },
  ] };
}

/** "기능 수업은 4시간을 채워야 시험을 볼 수 있다" */
function fillHoursFirst(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (\d+)(시간|번|회|일)[을를] 채워야 ([가-힣]+)[을를] (볼|신청할|받을) 수 있다/);
  if (!m) return undefined;
  const [, what, , unit, next, act] = m;
  const n = Number(m[2]);
  return { axis: "경계값", note: `${what} ${n}${unit} 채우기`, ask: `도중에 나간 ${josa(what, "을", "를")} 얼마로 세는지에 따라`, points: [
    { label: `${n - 1}${unit}`, value: `${josa(what, "을", "를")} ${n - 1}${unit} 마침`, applies: false, expected: `${josa(next, "을", "를")} ${act} 수 없고 1${josa(unit, "이", "가")} 남았다고 보인다` },
    { label: `${n}${unit}`, value: `${josa(what, "을", "를")} ${n}${unit} 마침`, applies: true, expected: `${josa(next, "을", "를")} ${act} 수 있다` },
    { label: "예약만 함", value: `${n - 1}${unit}을 마치고 마지막은 예약만 함`, applies: true, expected: `마친 것만 센다` },
    { label: "빠짐", value: "예약하고 가지 않음", applies: true, expected: "채운 것으로 세지 않는다" },
  ] };
}

/** "시험에 떨어지면 3일 뒤에 다시 볼 수 있다" */
function retryAfterDays(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]*시험|면접|심사)에(?:서)? (?:떨어지면|불합격하면) (\d+)일 뒤에 다시 (볼|신청할|받을) 수 있다/);
  if (!m) return undefined;
  const [, what, , act] = m;
  const n = Number(m[2]);
  return { axis: "경계값", note: `떨어진 뒤 ${n}일`, ask: `몇 번까지 다시 할 수 있고 돈을 또 내는지에 따라`, points: [
    { label: `${n - 1}일 뒤`, value: `1일에 떨어지고 ${n}일에 ${act} 날로 고름`, applies: false, expected: `고를 수 없고 ${n + 1}일부터라고 보인다` },
    { label: `${n}일 뒤`, value: `1일에 떨어지고 ${n + 1}일에 ${act} 날로 고름`, applies: true, expected: "고를 수 있다" },
    { label: "달이 바뀜", value: `31일에 떨어짐`, applies: true, expected: `다음 달 ${n}일부터 고를 수 있다` },
    { label: "그날 바로 신청", value: `떨어진 날 ${n}일 뒤 것을 미리 신청`, applies: true, open: true, expected: "되는지 기록해 PM에게 확인한다" },
  ] };
}

/** "시험은 100점에서 시작해 실수할 때마다 점수를 뺀다" */
function deductFrom(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (\d+)점에서 시작해(?:서)? ([가-힣]+) 때마다 점수를 뺀다/);
  if (!m) return undefined;
  const [, , full, when] = m;
  return { axis: "경계값", note: `${full}점에서 빼기`, ask: `무엇에 몇 점을 빼는지에 따라`, points: [
    { label: "처음", value: `한 번도 ${when.replace(/할$/, "하지").replace(/([^지])$/, "$1 일이")} 않음`, applies: true, expected: `${full}점이다` },
    { label: "한 번", value: `한 번 ${when} 때`, applies: true, expected: "얼마가 왜 빠졌는지 보인다" },
    { label: "잇따라 두 번", value: "같은 실수를 두 번", applies: true, expected: "두 번 모두 빠진다" },
    { label: "다 빠짐", value: `빠질 점수가 ${full}점보다 많음`, applies: true, expected: "0점 아래로 내려가지 않는다" },
  ] };
}

/** "수강료는 세 번에 나눠 낼 수 있다" */
function payInParts(text: string): Situations | undefined {
  const words = ["", "한", "두", "세", "네", "다섯", "여섯"];
  const m = text.match(/^([가-힣]+)[은는] (두|세|네|다섯|여섯|\d+) ?번에 나눠 낼 수 있다/);
  if (!m) return undefined;
  const what = m[1];
  const n = words.indexOf(m[2]) > 0 ? words.indexOf(m[2]) : Number(m[2]);
  const each = Math.floor(1000000 / n / 10) * 10;
  const last = 1000000 - each * (n - 1);
  const won = (x: number) => x.toLocaleString("ko-KR") + "원";
  return { axis: "경계값", note: `${n}번에 나눠 내기`, ask: `언제 얼마씩 내고, 제때 내지 않으면 어떻게 하는지에 따라`, points: [
    { label: "나누기", value: `${what} 1,000,000원을 ${n}번에`, applies: true, expected: last === each ? `${won(each)}씩이고 더하면 1,000,000원이다` : `${won(each)}과 ${won(last)}처럼 나뉘고 더하면 꼭 1,000,000원이다` },
    { label: "한 번 냄", value: "첫 번째만 냄", applies: true, expected: "남은 돈과 다음에 낼 날이 보인다" },
    { label: "제때 내지 않음", value: "두 번째 낼 날이 하루 지남", applies: true, expected: "내야 한다고 알린다" },
    { label: "도중에 그만둠", value: "첫 번째만 내고 그만둠", applies: true, open: true, expected: "돌려받거나 더 낼 돈을 어떻게 셈하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "안전벨트를 매지 않으면 바로 떨어진다" */
function failAtOnce(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[을를] ([가-힣]+지) 않으면 바로 (떨어진다|실격이다|실격된다|탈락한다)/);
  if (!m) return undefined;
  const [, what, how, end] = m;
  const out = { 떨어진다: "떨어진 것으로", 실격이다: "실격으로", 실격된다: "실격으로", 탈락한다: "탈락으로" }[end];
  return { axis: "정상", note: `${josa(what, "을", "를")} ${how} 않으면 바로`, ask: `도중에 풀리면 어떻게 하는지, 이의를 낼 수 있는지에 따라`, points: [
    { label: `${how} 않음`, value: `${josa(what, "을", "를")} ${how} 않고 시작`, applies: true, expected: `${out} 끝나고 이유가 남는다` },
    { label: "점수가 높음", value: `${how} 않았지만 다른 실수는 없음`, applies: true, expected: `점수와 관계없이 ${out} 남는다` },
    { label: "지킴", value: "지키고 시작", applies: true, expected: "그대로 이어진다" },
    { label: "잘못 적음", value: `지켰는데 ${out} 적음`, applies: true, expected: "고칠 수 있고 누가 고쳤는지 남는다" },
  ] };
}

/** "처음 온 사람은 안전 교육을 받아야 벽에 오를 수 있다" */
function lessonFirst(text: string): Situations | undefined {
  const m = text.match(/^(처음 온 (?:사람|회원|손님)|신규 회원|새 회원)[은는] ([가-힣 ]*(?:교육|강습|설명|연습))[을를] (?:받아야|들어야|마쳐야) ([가-힣]+)(에|을|를) ([가-힣]+) 수 있다/);
  if (!m) return undefined;
  const [, who, what, place, by, act] = m;
  const goal = `${place}${by} ${act}`;
  return { axis: "정상", note: `${what} 먼저`, ask: `다른 곳에서 받은 것도 인정하는지, 누가 확인하는지에 따라`, points: [
    { label: "받지 않음", value: `${who}이 ${josa(what, "을", "를")} 받지 않음`, applies: false, expected: `${goal} 수 없고 무엇을 먼저 해야 하는지 보인다` },
    { label: "받는 도중", value: `${josa(what, "을", "를")} 받다가 나감`, applies: false, expected: `받은 것으로 치지 않아 ${goal} 수 없다` },
    { label: "받음", value: `${josa(what, "을", "를")} 끝까지 받음`, applies: true, expected: `${goal} 수 있다` },
    { label: "전에 온 사람", value: `전에 ${josa(what, "을", "를")} 받은 사람이 다시 옴`, applies: true, expected: `또 받지 않고 ${goal} 수 있다` },
  ] };
}

/** "안전 교육은 6개월마다 다시 받아야 한다" */
function againEveryMonths(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (\d+)(개월|년)마다 (?:다시|새로) (받아야|해야|들어야|내야) 한다/);
  if (!m) return undefined;
  const [, what, count, unit] = m;
  const months = Number(count) * (unit === "년" ? 12 : 1);
  if (months < 1 || months > 60) return undefined;
  const at = (d: number) => new Date(Date.UTC(2026, months, d)).toISOString().slice(0, 10);
  return { axis: "경계값", note: `${what} ${count}${unit}마다`, ask: `기간이 끝나는 그날까지 되는지, 미리 하면 언제부터 다시 세는지에 따라`, points: [
    { label: `${count}${unit}이 되기 하루 전`, value: `2026-01-15에 하고 ${at(14)}에 이용`, applies: true, expected: "그대로 이용할 수 있다" },
    { label: `${count}${unit}이 되는 날`, value: `2026-01-15에 하고 ${at(15)}에 이용`, applies: true, open: true, expected: "이용할 수 있는지 기록해 PM에게 확인한다" },
    { label: `${count}${unit}이 지난 뒤`, value: `2026-01-15에 하고 ${at(16)}에 이용`, applies: true, expected: `${josa(what, "을", "를")} 다시 해야 한다고 알리고 하기 전에는 이용할 수 없다` },
    { label: "다시 함", value: `${at(16)}에 다시 함`, applies: true, expected: `바로 이용할 수 있고 그날부터 ${count}${unit}을 새로 센다` },
  ] };
}

/** "10회권은 다른 사람과 같이 쓸 수 있다" */
function shareTickets(text: string): Situations | undefined {
  const m = text.match(/^(\d+)회권[은는] (?:다른 사람|친구|가족)[과와이랑]* (?:같이|함께|나눠) 쓸 수 있다/);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (n < 3) return undefined;
  return { axis: "경계값", note: `${n}회권 같이 쓰기`, ask: `같이 쓰는 사람도 회원이어야 하는지, 한 번에 몇 명까지 되는지에 따라`, points: [
    { label: "둘이 입장", value: `${n}회 남은 때 둘이 입장`, applies: true, expected: `2회가 빠져 ${n - 2}회 남는다` },
    { label: "1회 남음", value: "1회 남은 때 둘이 입장", applies: false, expected: "한 명만 들어갈 수 있고 1회가 모자란다고 알린다" },
    { label: "동시에 씀", value: "1회 남은 때 두 사람이 동시에 입장", applies: true, expected: "한 명만 되고 남은 횟수가 0보다 작아지지 않는다" },
    { label: "기록", value: "친구가 씀", applies: true, expected: "주인이 누가 언제 썼는지 볼 수 있다" },
  ] };
}

/** "문제는 2주마다 바뀐다" */
function changesEveryWeeks(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (\d+)(주|일)마다 (?:모두 |전부 )?(?:바뀐다|바꾼다|교체한다|교체된다|새로 나온다)/);
  if (!m) return undefined;
  const [, what, count, unit] = m;
  const days = Number(count) * (unit === "주" ? 7 : 1);
  if (days < 2 || days > 90) return undefined;
  const at = (d: number) => new Date(Date.UTC(2026, 2, 2 + d)).toISOString().slice(0, 10);
  return { axis: "경계값", note: `${what} ${count}${unit}마다`, ask: `몇 시에 바뀌는지, 쉬는 날과 겹치면 어떻게 하는지에 따라`, points: [
    { label: "바뀌기 전날", value: `2026-03-02에 바뀌고 ${at(days - 1)}`, applies: true, expected: `같은 ${josa(what, "이", "가")} 보인다` },
    { label: "바뀌는 날", value: `2026-03-02에 바뀌고 ${at(days)}`, applies: true, expected: `새 ${josa(what, "이", "가")} 보인다` },
    { label: "그다음", value: `2026-03-02에 바뀌고 ${at(days * 2)}`, applies: true, expected: "또 바뀐다" },
    { label: "보는 도중", value: `${josa(what, "을", "를")} 보는 도중에 바뀜`, applies: true, expected: `없는 ${what}에 기록되지 않고 바뀌었다고 알린다` },
  ] };
}

/** "완등을 많이 한 순서로 순위를 보여 준다" */
function rankByMost(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[을를이가] (많이 한|많은|높은|긴|빠른) (?:순서|순)(?:로|대로|으로) (?:순위|랭킹)[을를] (?:보여 ?준다|매긴다|표시한다|정한다)/);
  if (!m) return undefined;
  const what = m[1];
  const top = { 높은: "높은", 긴: "긴", 빠른: "빠른" }[m[2]] ?? "많은";
  return { axis: "정상", note: `${what} 순위`, ask: `언제부터 언제까지의 기록으로 세는지, 같으면 어떻게 하는지에 따라`, points: [
    { label: "차이가 있음", value: `${josa(what, "이", "가")} 서로 다른 세 명`, applies: true, expected: `${top} 사람부터 1위, 2위, 3위다` },
    { label: "같음", value: `${josa(what, "이", "가")} 같은 두 명`, applies: true, open: true, expected: "순위를 어떻게 매기는지 기록해 PM에게 확인한다" },
    { label: "기록이 없음", value: `${josa(what, "이", "가")} 없는 회원`, applies: true, expected: "순위에 엉뚱한 자리로 나오지 않는다" },
    { label: "기록을 지움", value: `1위가 ${what} 기록을 지움`, applies: true, expected: "순위가 다시 매겨진다" },
  ] };
}

/** "강습은 네 명이 모이면 열린다" */
function opensWhenGathered(text: string): Situations | undefined {
  const words = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];
  const m = text.match(/^([가-힣 ]+?)[은는] (두|세|네|다섯|여섯|일곱|여덟|아홉|열|\d+) ?명(?:이|이 이상)? (?:모이면|차면|신청하면) (열린다|시작한다|확정된다|진행한다)/);
  if (!m) return undefined;
  const [, what, count, act] = m;
  const n = words.indexOf(count) > 0 ? words.indexOf(count) : Number(count);
  if (n < 2) return undefined;
  return { axis: "경계값", note: `${what} ${n}명 모이기`, ask: `언제까지 모여야 하는지, 모이지 않으면 돈을 언제 돌려주는지에 따라`, points: [
    { label: `${n - 1}명`, value: `${n - 1}명이 신청`, applies: false, expected: `아직 확정되지 않고 1명이 모자란다고 보인다` },
    { label: `${n}명`, value: `${n}명째 신청`, applies: true, expected: `${act.replace(/다$/, "다고")} 신청한 ${n}명 모두에게 알린다` },
    { label: "모인 뒤 취소", value: `${n}명이 모인 뒤 1명이 취소`, applies: true, open: true, expected: `${josa(what, "을", "를")} 그대로 하는지 기록해 PM에게 확인한다` },
    { label: "끝내 모이지 않음", value: `전날까지 ${n - 1}명`, applies: true, expected: "열리지 않는다고 알리고 낸 돈을 돌려준다" },
  ] };
}

/** "반찬은 세 가지부터 주문할 수 있다" */
function orderAtLeastKinds(text: string): Situations | undefined {
  const words = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];
  const m = text.match(/^([가-힣 ]+?)[은는] (두|세|네|다섯|여섯|일곱|여덟|아홉|열|\d+) ?(가지|종류)부터 (주문|예약|신청|구매)할 수 있다/);
  if (!m) return undefined;
  const [, what, count, , act] = m;
  const n = words.indexOf(count) > 0 ? words.indexOf(count) : Number(count);
  if (n < 2) return undefined;
  return { axis: "경계값", note: `${what} ${n}가지부터`, ask: `같은 것을 여러 개 담으면 몇 가지로 세는지에 따라`, points: [
    { label: `${n - 1}가지`, value: `${what} ${n - 1}가지`, applies: false, expected: `${act}할 수 없고 1가지를 더 담아야 한다고 보인다` },
    { label: `${n}가지`, value: `${what} ${n}가지`, applies: true, expected: `${act}할 수 있다` },
    { label: "같은 것만", value: `같은 ${what}만 ${n}개`, applies: true, open: true, expected: `${n}가지로 세는지 기록해 PM에게 확인한다` },
    { label: "담았다 뺌", value: `${n}가지를 담고 하나를 뺌`, applies: false, expected: `${act}할 수 없다` },
  ] };
}

/** "매운맛은 세 단계 중에서 고른다" */
function pickLevel(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (두|세|네|다섯|\d+) ?단계 중(?:에서|에) (?:하나를 )?고(?:른다|를 수 있다)/);
  if (!m) return undefined;
  const [, what, count] = m;
  return { axis: "정상", note: `${what} ${count} 단계`, ask: `단계 이름이 무엇이고, 처음에 골라져 있는 것이 있는지에 따라`, points: [
    { label: "단계마다", value: `${count} 단계를 하나씩 고름`, applies: true, expected: "고른 단계가 주문 내역에 그대로 남는다" },
    { label: "고르지 않음", value: `${josa(what, "을", "를")} 고르지 않고 주문`, applies: false, expected: "고르라고 안내하거나, 정해진 단계로 주문된다고 미리 보인다" },
    { label: "바꿈", value: "담은 뒤 다른 단계로 바꿈", applies: true, expected: "마지막에 고른 단계로 주문된다" },
    { label: "단계가 다른 두 개", value: "같은 것을 단계만 다르게 두 개", applies: true, expected: "합쳐지지 않고 따로 담긴다" },
  ] };
}

/** "알레르기 재료가 들어 있으면 주문하기 전에 알려 준다" */
function warnIngredient(text: string): Situations | undefined {
  const m = text.match(/^(알레르기|알레르겐|못 먹는)[가-힣 ]*[이가] (?:들어 있으면|들어가면|있으면) ([가-힣]+)하기 전에 (?:알려 ?준다|알린다|안내한다|경고한다)/);
  if (!m) return undefined;
  const act = m[2];
  return { axis: "정상", note: "알레르기 재료 알림", ask: `어떤 재료를 알리는지, 알린 뒤에도 할 수 있는지에 따라`, points: [
    { label: "들어 있음", value: `땅콩 알레르기인 회원이 땅콩이 든 것을 ${act}`, applies: true, expected: `${act}하기 전에 땅콩이 들어 있다고 보인다` },
    { label: "들어 있지 않음", value: `땅콩 알레르기인 회원이 땅콩이 없는 것을 ${act}`, applies: true, expected: "알리지 않는다" },
    { label: "여러 개 중 하나", value: `세 개를 담고 하나에만 땅콩`, applies: true, expected: "어느 것에 들어 있는지 보인다" },
    { label: "재료가 바뀜", value: "담은 뒤 재료에 땅콩이 더해짐", applies: true, expected: `${act}할 때 다시 확인해 알린다` },
  ] };
}

/** "그릇을 돌려주지 않으면 2,000원을 받는다" */
function chargeIfKept(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[을를] (?:돌려주지|반납하지) 않으면 (\d[\d,]*)원을 (?:받는다|낸다|내야 한다|물린다)/);
  if (!m) return undefined;
  const [, what] = m;
  const won = Number(m[2].replaceAll(",", ""));
  const money = (x: number) => x.toLocaleString("ko-KR") + "원";
  return { axis: "정상", note: `${what} 돌려주지 않음`, ask: `언제까지 돌려주지 않으면 받는지, 깨지면 어떻게 하는지에 따라`, points: [
    { label: "돌려줌", value: `${josa(what, "을", "를")} 모두 돌려줌`, applies: true, expected: "돈을 받지 않는다" },
    { label: "돌려주지 않음", value: `${what} 1개를 돌려주지 않음`, applies: true, expected: `${money(won)}을 받고 왜 받는지 보인다` },
    { label: "일부만", value: `${what} 3개 중 1개만 돌려줌`, applies: true, open: true, expected: `돌려주지 않은 2개만큼 ${money(won * 2)}인지 기록해 PM에게 확인한다` },
    { label: "나중에 돌려줌", value: `${money(won)}을 낸 뒤 ${josa(what, "을", "를")} 돌려줌`, applies: true, open: true, expected: "낸 돈을 돌려주는지 기록해 PM에게 확인한다" },
  ] };
}

/** "저녁 8시가 넘으면 남은 반찬을 반값에 판다" */
function halfAfterHour(text: string): Situations | undefined {
  const m = text.match(/^(오전|오후|저녁|밤) (\d{1,2})시[가이] (?:넘으면|지나면) ([가-힣 ]+?)[을를] (반값|절반 값|(\d{1,2})% 싸게)(?:에|으로)? (?:판다|팔 수 있다|준다)/);
  if (!m) return undefined;
  const [, part, hour, what] = m;
  const h = Number(hour) + (part === "오전" || Number(hour) === 12 ? 0 : 12);
  if (h < 1 || h > 23) return undefined;
  const cut = m[5] ? Number(m[5]) : 50;
  const now = (10000 * (100 - cut) / 100).toLocaleString("ko-KR") + "원";
  return { axis: "경계값", note: `${h}:00 뒤 ${m[4]}`, ask: `주문한 때와 받는 때 중 무엇으로 보는지, 쿠폰도 함께 쓸 수 있는지에 따라`, points: [
    { label: "넘기 전", value: `${h - 1}:59에 10,000원짜리`, applies: true, expected: "10,000원이다" },
    { label: "넘은 뒤", value: `${h}:01에 10,000원짜리`, applies: true, expected: `${now}이고 원래 값도 함께 보인다` },
    { label: "담아 두고 넘김", value: `${h - 1}:59에 담고 ${h}:01에 결제`, applies: true, expected: "결제 화면에 보인 값과 실제로 낸 값이 같다" },
    { label: "다음 날", value: "다음 날 아침", applies: true, expected: "10,000원으로 돌아온다" },
  ] };
}

/** "후기를 쓰면 다음에 쓸 수 있는 500원을 준다" */
function rewardForReview(text: string): Situations | undefined {
  const m = text.match(/^(후기|리뷰|사진 후기)[을를] (?:쓰면|남기면|올리면) (?:다음에 쓸 수 있는 )?(\d[\d,]*)(원|포인트|점)[을를]? ?(?:준다|적립한다|적립해 준다)/);
  if (!m) return undefined;
  const [, what, count, unit] = m;
  const prize = count + unit;
  return { axis: "정상", note: `${what} 쓰면 ${prize}`, ask: `언제까지 쓸 수 있고, 후기를 지우면 되돌리는지에 따라`, points: [
    { label: "처음 씀", value: `${josa(what, "을", "를")} 한 번 씀`, applies: true, expected: `${josa(prize, "이", "가")} 한 번 들어오고 내역에 남는다` },
    { label: "고침", value: `쓴 ${josa(what, "을", "를")} 고침`, applies: true, expected: "또 주지 않는다" },
    { label: "지우고 다시 씀", value: `${josa(what, "을", "를")} 지우고 다시 씀`, applies: true, expected: "또 주지 않는다" },
    { label: "사지 않음", value: "사지 않은 것", applies: false, expected: `${josa(what, "을", "를")} 쓸 수 없고 ${prize}도 주지 않는다` },
  ] };
}

/** "만든 그릇은 굽는 데 4주가 걸린다" */
function takesWeeks(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] ([가-힣 ]+) 데 (\d+)(주|일)[가이] 걸린다/);
  if (!m) return undefined;
  const [, what, doing, count, unit] = m;
  const days = Number(count) * (unit === "주" ? 7 : 1);
  if (days < 2 || days > 180) return undefined;
  const at = (d: number) => new Date(Date.UTC(2026, 2, 2 + d)).toISOString().slice(0, 10);
  return { axis: "경계값", note: `${doing} 데 ${count}${unit}`, ask: `쉬는 날도 세는지, 늦어지면 어떻게 알리는지에 따라`, points: [
    { label: "맡긴 날", value: `2026-03-02에 맡김`, applies: true, expected: `${at(days)}쯤 된다고 보인다` },
    { label: "그 전날", value: `2026-03-02에 맡기고 ${at(days - 1)}`, applies: true, expected: "아직 하고 있다고 보인다" },
    { label: "일찍 끝남", value: `${at(days - 3)}에 끝남`, applies: true, expected: "끝난 것으로 바뀌고 바로 알린다" },
    { label: "늦어짐", value: `${at(days + 1)}에도 끝나지 않음`, applies: true, open: true, expected: "끝난 것으로 바뀌지 않고, 늦어진다고 알리는지 기록해 PM에게 확인한다" },
  ] };
}

/** "찾으러 오지 않으면 두 달 뒤에 버린다" */
function discardAfterMonths(text: string): Situations | undefined {
  const words = ["", "한", "두", "세", "네", "다섯", "여섯"];
  const m = text.match(/^(?:([가-힣 ]+?)[을를] )?(?:찾으러 오지|찾아가지|가져가지) 않으면 (한|두|세|네|다섯|여섯|\d+) ?(달|개월) 뒤(?:에)? (버린다|폐기한다|처분한다)/);
  if (!m) return undefined;
  const n = words.indexOf(m[2]) > 0 ? words.indexOf(m[2]) : Number(m[2]);
  if (n < 1 || n > 12) return undefined;
  const at = (d: number) => new Date(Date.UTC(2026, 2 + n, d)).toISOString().slice(0, 10);
  const end = m[4];
  return { axis: "경계값", note: `찾지 않고 ${n}달`, ask: `언제부터 세는지, 버리기 전에 몇 번 알리는지에 따라`, points: [
    { label: "하루 전", value: `2026-03-10에 알리고 ${at(9)}`, applies: true, expected: "아직 찾을 수 있다" },
    { label: "그날", value: `2026-03-10에 알리고 ${at(10)}`, applies: true, open: true, expected: `찾을 수 있는지 기록해 PM에게 확인한다` },
    { label: "지난 뒤", value: `2026-03-10에 알리고 ${at(11)}`, applies: true, expected: `${end.replace(/린다$/, "린").replace(/한다$/, "한")} 것으로 남고 찾을 수 없다고 보인다` },
    { label: "찾아간 것", value: `찾아간 뒤 ${at(11)}`, applies: true, expected: "찾아간 것으로 그대로 남는다" },
  ] };
}

/** "예약금은 만 원이고 수업료에서 뺀다" */
function depositFromFee(text: string): Situations | undefined {
  const m = text.match(/^(예약금|계약금|보증금)은 (만|\d+만|\d[\d,]*) ?원이고 ([가-힣 ]+?)에서 (?:뺀다|빼 준다|제한다)/);
  if (!m) return undefined;
  const [, what, amount, fee] = m;
  const won = amount === "만" ? 10000 : amount.endsWith("만") ? Number(amount.slice(0, -1)) * 10000 : Number(amount.replaceAll(",", ""));
  const money = (x: number) => x.toLocaleString("ko-KR") + "원";
  return { axis: "경계값", note: `${fee}에서 ${what} ${money(won)} 빼기`, ask: `오지 않거나 취소하면 돌려주는지에 따라`, points: [
    { label: "더 비쌈", value: `${fee} ${money(won * 5)}`, applies: true, expected: `${money(won * 4)}만 더 낸다` },
    { label: "같음", value: `${fee} ${money(won)}`, applies: true, expected: "더 낼 돈이 0원이다" },
    { label: "더 쌈", value: `${fee} ${money(won / 2)}`, applies: true, open: true, expected: "0원보다 작아지지 않고, 남은 돈을 돌려주는지 기록해 PM에게 확인한다" },
    { label: "내지 않음", value: `${josa(what, "을", "를")} 내지 않음`, applies: false, expected: "예약이 확정되지 않는다" },
  ] };
}

/** "물레는 다섯 대뿐이다" */
function onlySoMany(text: string): Situations | undefined {
  const words = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];
  const m = text.match(/^([가-힣 ]+?)[은는] (한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|\d+) ?(대|개|자리|벌|켤레|칸)(?:뿐이다|밖에 없다|만 있다)/);
  if (!m) return undefined;
  const [, what, count, unit] = m;
  const n = words.indexOf(count) > 0 ? words.indexOf(count) : Number(count);
  if (n < 1) return undefined;
  return { axis: "경계값", note: `${what} ${n}${unit}`, ask: `고장 나서 줄어들면 이미 받은 예약을 어떻게 하는지에 따라`, points: [
    { label: `${n}번째`, value: `같은 시간에 ${n}번째 예약`, applies: true, expected: "예약되고 남은 것이 없다고 보인다" },
    { label: `${n + 1}번째`, value: `같은 시간에 ${n + 1}번째 예약`, applies: false, expected: "예약되지 않고 다른 시간을 고를 수 있다" },
    { label: "동시에", value: `1${unit} 남은 때 두 사람이 동시에 예약`, applies: true, expected: "한 사람만 되고 다른 사람에게는 찼다고 알린다" },
    { label: "취소하면", value: `꽉 찬 뒤 한 명이 취소`, applies: true, expected: `1${josa(unit, "이", "가")} 비어 다시 예약할 수 있다` },
  ] };
}

/** "초등학생은 부모와 함께 와야 한다" */
function comeWithParent(text: string): Situations | undefined {
  const m = text.match(/^(초등학생|어린이|아이|중학생|미성년자)[은는] (부모|보호자|어른)[와과] 함께 (?:와야|있어야|들어가야|해야) 한다/);
  if (!m) return undefined;
  const [, who, whom] = m;
  return { axis: "정상", note: `${who}은 ${whom}와 함께`, ask: `한 명이 몇 명까지 데려올 수 있고, 나이를 무엇으로 확인하는지에 따라`, points: [
    { label: "혼자", value: `${who} 혼자 예약`, applies: false, expected: `예약되지 않고 ${josa(whom, "이", "가")} 함께 와야 한다고 보인다` },
    { label: "함께", value: `${josa(who, "과", "와")} ${whom} 1명`, applies: true, expected: "예약할 수 있다" },
    { label: "도중에 뺌", value: `함께 예약한 뒤 ${whom}만 취소`, applies: false, expected: `${who} 혼자 남지 않게 막거나 함께 취소할지 묻는다` },
    { label: "나이가 지난 사람", value: "나이 제한을 넘긴 사람 혼자", applies: true, expected: "예약할 수 있다" },
  ] };
}

/** "들어온 책은 일주일 동안 맡아 준다" */
function keepOneWeek(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (일주일|보름) 동안 (?:맡아|보관해) ?(?:준다|둔다)/);
  if (!m) return undefined;
  const [, what, span] = m;
  const end = (d: number) => new Date(Date.UTC(2026, 2, 10 + (span === "일주일" ? 7 : 15) + d)).toISOString().slice(0, 10);
  return { axis: "경계값", note: `${span} 맡아 주기`, ask: `알린 날과 들어온 날 중 언제부터 세고, 지나면 어떻게 하는지에 따라`, points: [
    { label: `${span}이 되기 전날`, value: `2026-03-10에 들어오고 ${end(-1)}`, applies: true, expected: "찾아갈 수 있다" },
    { label: `${span}이 되는 날`, value: `2026-03-10에 들어오고 ${end(0)}`, applies: true, open: true, expected: "찾아갈 수 있는지 기록해 PM에게 확인한다" },
    { label: `${span}이 지난 날`, value: `2026-03-10에 들어오고 ${end(1)}`, applies: true, expected: "맡아 두지 않는다고 알리고, 낸 돈을 어떻게 하는지 보인다" },
    { label: "찾아간 뒤", value: `찾아간 뒤 ${end(1)}`, applies: true, expected: "지났다는 알림이 오지 않는다" },
  ] };
}

/** "책은 10% 할인하고 5% 적립한다" */
function offAndPoint(text: string): Situations | undefined {
  const m = text.match(/(\d{1,2})% 할인하고 (\d{1,2})%[를을]? 적립/);
  if (!m) return undefined;
  const [off, point] = [Number(m[1]), Number(m[2])];
  const [paid, saved] = [20000 * (100 - off) / 100, 20000 * point / 100];
  const money = (x: number) => x.toLocaleString("ko-KR") + "원";
  return { axis: "경계값", note: `${off}% 할인하고 ${point}% 적립`, ask: `할인한 값과 원래 값 중 무엇으로 적립하는지, 언제 적립하는지에 따라`, points: [
    { label: "낸 돈", value: "20,000원짜리 하나", applies: true, expected: `${money(paid)}을 낸다` },
    { label: "적립한 돈", value: "20,000원짜리를 산 뒤 적립 내역", applies: true, open: true, expected: `${money(paid * point / 100)}인지 ${money(saved)}인지 기록해 PM에게 확인한다` },
    { label: "1원 미만", value: "12,350원짜리 하나", applies: true, expected: "낸 돈과 적립한 돈이 1원 단위로 떨어지고 내역과 같다" },
    { label: "환불", value: "산 것을 환불", applies: true, expected: "낸 돈을 돌려주고 적립한 것은 되돌린다" },
  ] };
}

/** "모임에 두 번 빠지면 다음 모임은 신청할 수 없다" */
function banAfterAbsences(text: string): Situations | undefined {
  const words = ["", "한", "두", "세", "네", "다섯"];
  const m = text.match(/^([가-힣 ]+?)에 (한|두|세|네|다섯|\d+) ?(?:번|회) (빠지면|오지 않으면|안 오면) 다음 [가-힣 ]+?[은는을를] (신청|예약|참여)할 수 없다/);
  if (!m) return undefined;
  const [, what, count, , act] = m;
  const n = words.indexOf(count) > 0 ? words.indexOf(count) : Number(count);
  if (n < 2) return undefined;
  return { axis: "경계값", note: `${what}에 ${n}번 빠짐`, ask: `이어서 빠진 것만 세는지, 언제 다시 할 수 있는지에 따라`, points: [
    { label: `${n - 1}번 빠짐`, value: `${what}에 ${n - 1}번 빠짐`, applies: true, expected: `다음 것을 ${act}할 수 있고 한 번 더 빠지면 막힌다고 보인다` },
    { label: `${n}번 빠짐`, value: `${what}에 ${n}번 빠짐`, applies: false, expected: `다음 것을 ${act}할 수 없고 왜 안 되는지 보인다` },
    { label: "미리 취소", value: `${n - 1}번 빠지고 한 번은 미리 취소`, applies: true, expected: "빠진 것으로 세지 않는다" },
    { label: "다다음", value: `${n}번 빠지고 다음 것이 끝난 뒤`, applies: true, open: true, expected: `다시 ${act}할 수 있는지 기록해 PM에게 확인한다` },
  ] };
}

/** "작가를 만나는 날은 책을 산 사람만 신청할 수 있다" */
function buyersOnly(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+)[은는] ([가-힣]+)[을를] (산|구매한|예매한) (?:사람|회원|고객)만 (신청|예약|참여|응모)할 수 있다/);
  if (!m) return undefined;
  const [, , what, how, act] = m;
  return { axis: "정상", note: `${josa(what, "을", "를")} ${how} 사람만 ${act}`, ask: `언제부터 산 것을 세는지, 다른 곳에서 산 것도 되는지에 따라`, points: [
    { label: "샀음", value: `${josa(what, "을", "를")} ${how} 회원`, applies: true, expected: `${act}할 수 있다` },
    { label: "사지 않음", value: `${josa(what, "을", "를")} 사지 않은 회원`, applies: false, expected: `${act}할 수 없고 무엇을 사야 하는지 보인다` },
    { label: "환불함", value: `${act}한 뒤 ${josa(what, "을", "를")} 환불`, applies: true, open: true, expected: `${josa(act, "이", "가")} 취소되는지 기록해 PM에게 확인한다` },
    { label: "둘을 삼", value: `${josa(what, "을", "를")} 두 번 ${how} 회원`, applies: true, expected: `${act}은 한 번만 된다` },
  ] };
}

/** "두 시간을 넘기면 10분마다 500원을 더 받는다" */
function payAfterHours(text: string): Situations | undefined {
  const words = ["", "한", "두", "세", "네", "다섯", "여섯"];
  const m = text.match(/(한|두|세|네|다섯|여섯|\d+) ?시간(?:을|이) (?:넘기면|넘으면|지나면) (\d+)분마다 (\d[\d,]*)원(?:을|씩)? (?:더 )?(?:받는다|낸다|붙는다|내야 한다)/);
  if (!m) return undefined;
  const h = words.indexOf(m[1]) > 0 ? words.indexOf(m[1]) : Number(m[1]);
  const step = Number(m[2]);
  const won = Number(m[3].replaceAll(",", ""));
  if (h < 1 || step < 2 || step > 60) return undefined;
  const money = (x: number) => x.toLocaleString("ko-KR") + "원";
  return { axis: "경계값", note: `${h}시간 넘으면 ${step}분마다 ${money(won)}`, points: [
    { label: "딱 맞춤", value: `${h}시간 0분`, applies: true, expected: "더 받지 않는다" },
    { label: "조금 넘김", value: `${h}시간 1분`, applies: true, open: true, expected: `${money(won)}을 더 받는지, ${step}분을 채워야 받는지 기록해 PM에게 확인한다` },
    { label: "한 번 채움", value: `${h}시간 ${step === 60 ? 60 : step}분`, applies: true, expected: `${money(won)}을 더 받는다` },
    { label: "세 번 채움", value: `${h * 60 + step * 3}분`, applies: true, expected: `${money(won * 3)}을 더 받고 얼마나 넘겼는지 보인다` },
  ] };
}

/** "음료를 하나 시키면 한 시간이 무료다" */
function freeHourWithDrink(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[을를] (?:하나|한 잔|한 개) (?:시키면|주문하면|사면) (한|두|세|\d+) ?시간(?:이|은|을)? (?:무료다|공짜다|무료로 준다)/);
  if (!m) return undefined;
  const [, what, hours] = m;
  return { axis: "정상", note: `${what} 하나에 ${hours} 시간 무료`, ask: `여러 개를 시키면 시간도 늘어나는지, 언제부터 세는지에 따라`, points: [
    { label: "하나", value: `${what} 하나`, applies: true, expected: `${hours} 시간이 0원이다` },
    { label: "둘", value: `${what} 둘`, applies: true, open: true, expected: "시간이 두 배가 되는지 기록해 PM에게 확인한다" },
    { label: "시키지 않음", value: `${josa(what, "을", "를")} 시키지 않음`, applies: true, expected: "처음부터 돈을 받는다" },
    { label: "취소함", value: `${josa(what, "을", "를")} 시켰다가 취소`, applies: true, expected: "무료 시간이 사라지고 그것을 알린다" },
  ] };
}

/** "단골은 열 번 오면 한 번 공짜다" */
function freeAfterVisits(text: string): Situations | undefined {
  const words = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];
  const m = text.match(/(다섯|여섯|일곱|여덟|아홉|열|\d+) ?번 (?:오면|방문하면|이용하면) (?:한|1) ?번(?:은|이)? (?:공짜다|무료다|공짜로 해 ?준다|무료로 해 ?준다)/);
  if (!m) return undefined;
  const n = words.indexOf(m[1]) > 0 ? words.indexOf(m[1]) : Number(m[1]);
  if (n < 2) return undefined;
  return { axis: "경계값", note: `${n}번 오면 한 번 공짜`, ask: `${n}번째가 공짜인지 그다음이 공짜인지, 언제까지 쓸 수 있는지에 따라`, points: [
    { label: `${n - 1}번 옴`, value: `${n - 1}번 옴`, applies: true, expected: "아직 공짜가 아니고 1번 남았다고 보인다" },
    { label: `${n}번 옴`, value: `${n}번 옴`, applies: true, expected: "공짜로 쓸 수 있는 것이 1번 생긴다" },
    { label: "쓴 뒤", value: `공짜를 쓰고 한 번 더 옴`, applies: true, expected: "처음부터 다시 세고 공짜로 온 것을 셌는지 보인다" },
    { label: "하루에 두 번", value: "같은 날 두 번 옴", applies: true, open: true, expected: "두 번으로 세는지 기록해 PM에게 확인한다" },
  ] };
}

/** "조각을 잃어버린 게임은 고칠 때까지 빌려주지 않는다" */
function notLentUntilFixed(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?) ([가-힣]+)[은는] (고칠|채울|수리할|확인할) 때까지 (빌려주지|내주지|팔지|보여 주지) 않는다/);
  if (!m) return undefined;
  const [, state, what, until, act] = m;
  const does = { 빌려주지: "빌릴", 내주지: "받을", 팔지: "살", "보여 주지": "볼" }[act];
  const done = { 고칠: "고친", 채울: "채운", 수리할: "수리한", 확인할: "확인한" }[until];
  return { axis: "정상", note: `${state} ${what}`, ask: `누가 언제 다시 풀고, 이미 예약한 사람에게는 어떻게 알리는지에 따라`, points: [
    { label: "막 표시함", value: `${state} ${josa(what, "으로", "로")} 표시`, applies: false, expected: `${does} 수 없고 왜 안 되는지 보인다` },
    { label: `${done} 뒤`, value: `${done} 것으로 바꿈`, applies: true, expected: `다시 ${does} 수 있다` },
    { label: "먼저 예약한 사람", value: `예약된 ${josa(what, "이", "가")} ${state} 것으로 바뀜`, applies: true, expected: "예약한 사람에게 알린다" },
    { label: "하나 더 있음", value: `같은 ${josa(what, "이", "가")} 하나 더 있음`, applies: true, expected: `남은 것은 ${does} 수 있다` },
  ] };
}

/** "사람 수를 넣으면 할 수 있는 게임을 보여 준다" */
function showByHeadcount(text: string): Situations | undefined {
  const m = text.match(/^(사람 수|인원|인원수|명수)[을를] (?:넣으면|적으면|고르면|입력하면) ([가-힣]+) 수 있는 ([가-힣]+)[을를] (?:보여 ?준다|추천한다|찾아 ?준다)/);
  if (!m) return undefined;
  const [, , act, what] = m;
  return { axis: "경계값", note: `사람 수에 맞는 ${what}`, ask: `맞는 것이 없으면 무엇을 보여 주는지에 따라`, points: [
    { label: "가장 적은 수", value: `2~4명 ${what}에 2명`, applies: true, expected: `그 ${josa(what, "이", "가")} 나온다` },
    { label: "가장 많은 수", value: `2~4명 ${what}에 4명`, applies: true, expected: `그 ${josa(what, "이", "가")} 나온다` },
    { label: "하나 넘음", value: `2~4명 ${what}에 5명`, applies: true, expected: `그 ${josa(what, "이", "가")} 나오지 않는다` },
    { label: "맞는 것이 없음", value: "50명", applies: true, expected: `${act} 수 있는 것이 없다고 알린다` },
    { label: "0명", value: "0명", applies: false, expected: "다시 적으라고 안내한다" },
  ] };
}

/** "처음 30분은 기본 요금 6,000원을 받는다" */
function baseFeeFirst(text: string): Situations | undefined {
  const m = text.match(/^(?:처음|첫) (\d+)(분|시간)(?:은|까지는|까지) (?:기본 ?요금(?:으로|은|이)? ?)(\d[\d,]*)원(?:을|이)? ?(?:받는다|낸다|이다|다)/);
  if (!m) return undefined;
  const [, n, unit, won] = m;
  return { axis: "경계값", note: `처음 ${n}${unit}은 ${won}원`, ask: `${n}${unit}을 넘긴 뒤에는 얼마씩 더하고, 쓰지 않은 시간을 돌려주는지에 따라`, points: [
    { label: "잠깐 씀", value: `1${unit}만 씀`, applies: true, expected: `${won}원이다` },
    { label: "다 채움", value: `${n}${unit}`, applies: true, expected: `${won}원이다` },
    { label: "조금 넘김", value: `${Number(n) + 1}${unit}`, applies: true, open: true, expected: `${won}원에 얼마가 더해지는지 기록해 PM에게 확인한다` },
    { label: "바로 그만둠", value: "시작하자마자 그만둠", applies: true, expected: "돈을 받는지와 그 까닭이 보인다" },
  ] };
}

/** "당구대를 옮기면 쓴 시간을 이어서 센다" */
function moveKeepsTime(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[을를] (?:옮기면|바꾸면) (?:쓴 |이용한 |지난 )?시간을 이어서 (?:센다|잰다|계산한다)/);
  if (!m) return undefined;
  const what = m[1];
  return { axis: "정상", note: `옮긴 ${what}에서 이어 세기`, ask: `요금이 다른 곳으로 옮기면 어느 요금으로 받는지에 따라`, points: [
    { label: "한 번 옮김", value: `20분 쓰고 ${josa(what, "을", "를")} 옮겨 10분`, applies: true, expected: "모두 30분으로 센다" },
    { label: "두 번 옮김", value: `10분씩 쓰며 ${josa(what, "을", "를")} 두 번 옮김`, applies: true, expected: "모두 30분으로 센다" },
    { label: "옮긴 뒤 처음 자리", value: `옮긴 뒤 처음 ${josa(what, "을", "를")} 봄`, applies: true, expected: "비어 있다고 나오고 다른 사람이 쓸 수 있다" },
    { label: "요금이 다름", value: `요금이 다른 ${josa(what, "으로", "로")} 옮김`, applies: true, open: true, expected: "앞뒤 시간을 어느 요금으로 셈하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "먼저 목표 점수를 채운 사람이 이긴다" */
function reachGoalWins(text: string): Situations | undefined {
  const m = text.match(/^먼저 (목표 점수|\d+점)[을를] (?:채운|낸|얻은|넘긴|딴) (사람|팀|쪽)이 이긴다/);
  if (!m) return undefined;
  const goal = m[1] === "목표 점수" ? 20 : Number(m[1].replace("점", ""));
  if (goal < 2) return undefined;
  return { axis: "경계값", note: `먼저 ${goal}점을 채우면 이김`, ask: `목표를 넘겨도 이기는지, 이긴 뒤 점수를 고치면 어떻게 하는지에 따라`, points: [
    { label: "하나 모자람", value: `${goal - 1}점`, applies: true, expected: "아직 끝나지 않고 이어서 한다" },
    { label: "딱 채움", value: `${goal}점`, applies: true, expected: "이겼다고 나오고 점수가 더 오르지 않는다" },
    { label: "넘김", value: `${goal - 1}점에서 2점을 한꺼번에 얻음`, applies: true, open: true, expected: "이기는지 점수가 깎이는지 기록해 PM에게 확인한다" },
    { label: "이긴 뒤 고침", value: `${goal}점을 채운 뒤 1점을 되돌림`, applies: true, expected: "이긴 것이 취소되고 이어서 한다" },
  ] };
}

/** "평균 점수를 소수 셋째 자리까지 보여 준다" */
function showDecimals(text: string): Situations | undefined {
  const m = text.match(/^(평균 ?[가-힣 ]*?)[을를은는] 소수(?:점)? (첫째|둘째|셋째|1|2|3) ?(?:번째 )?자리까지 (?:보여 ?준다|표시한다|나타낸다|나온다)/);
  if (!m) return undefined;
  const n = Number(m[2]) || ["첫째", "둘째", "셋째"].indexOf(m[2]) + 1;
  return { axis: "경계값", note: `소수 ${n}자리까지`, ask: `나머지 자리를 반올림하는지 버리는지에 따라`, points: [
    { label: "나누어떨어지지 않음", value: "10을 3으로 나눔", applies: true, expected: `${(10 / 3).toFixed(n)}이다` },
    { label: "반올림하면 달라짐", value: "20을 3으로 나눔", applies: true, open: true, expected: `${(20 / 3).toFixed(n)}인지 ${(Math.floor((20 / 3) * 10 ** n) / 10 ** n).toFixed(n)}인지 기록해 PM에게 확인한다` },
    { label: "나누어떨어짐", value: "12를 4로 나눔", applies: true, expected: `${(3).toFixed(n)}처럼 자릿수를 맞추는지 3으로 보이는지 다른 화면과 같다` },
    { label: "아직 없음", value: "기록이 하나도 없음", applies: true, expected: "오류나 NaN이 아니라 아직 없다고 나온다" },
  ] };
}

/** "잘못 누른 점수는 바로 되돌릴 수 있다" */
function undoTap(text: string): Situations | undefined {
  const m = text.match(/^잘못 (누른|적은|넣은|입력한) ([가-힣]+)[은는을를] (?:바로 |언제든 )?(?:되돌릴|취소할|고칠) 수 있다/);
  if (!m) return undefined;
  const what = m[2];
  return { axis: "정상", note: `잘못 ${m[1]} ${what} 되돌리기`, ask: `몇 번 전까지 되돌리고, 차례가 넘어간 뒤에도 되돌릴 수 있는지에 따라`, points: [
    { label: "바로 되돌림", value: `${josa(what, "을", "를")} 한 번 올리고 되돌림`, applies: true, expected: `올리기 전 ${josa(what, "이", "가")} 된다` },
    { label: "연달아 되돌림", value: "세 번 올리고 세 번 되돌림", applies: true, expected: "처음과 같아진다" },
    { label: "차례가 넘어간 뒤", value: "다음 사람 차례에서 되돌림", applies: true, open: true, expected: "누구의 것이 바뀌는지 기록해 PM에게 확인한다" },
    { label: "되돌릴 것이 없음", value: "아무것도 올리지 않고 되돌림", applies: false, expected: "0보다 작아지지 않고 그대로다" },
  ] };
}

/** "텃밭은 3월부터 11월까지 쓸 수 있다" */
function monthsOnly(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] (\d{1,2})월(?:부터|에서|~) ?(\d{1,2})월까지(?:만)? ([가-힣]+) 수 있다/);
  if (!m) return undefined;
  const [, what, a, b, act] = m;
  const [from, to] = [Number(a), Number(b)];
  if (from < 1 || from > 12 || to < 1 || to > 12 || from === to) return undefined;
  const last = (x: number) => new Date(Date.UTC(2026, x, 0)).getUTCDate();
  const prev = from === 1 ? 12 : from - 1;
  const next = to === 12 ? 1 : to + 1;
  return { axis: "경계값", note: `${from}월부터 ${to}월까지`, ask: `그 밖의 달에는 무엇이 보이고, 기간이 끝날 때 쓰던 것은 어떻게 하는지에 따라`, points: [
    { label: "시작 하루 전", value: `${prev}월 ${last(prev)}일`, applies: false, expected: `${act} 수 없고 ${from}월 1일부터라고 알린다` },
    { label: "첫날", value: `${from}월 1일`, applies: true, expected: `${act} 수 있다` },
    { label: "마지막 날", value: `${to}월 ${last(to)}일`, applies: true, expected: `${act} 수 있다` },
    { label: "끝난 다음 날", value: `${next}월 1일`, applies: false, expected: `${act} 수 없고 끝났다고 알린다` },
    { label: "쓰던 중 끝남", value: `${to}월 ${last(to)}일에 ${josa(what, "을", "를")} 쓰던 사람`, applies: true, open: true, expected: "끝나기 전에 알리고 남은 것을 어떻게 하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "두 주 동안 오지 않으면 문자로 알린다" */
function awayNotify(text: string): Situations | undefined {
  const m = text.match(/(한 주|두 주|세 주|일주일|보름|한 달|\d+일) 동안 (오지|들어오지|접속하지|쓰지|이용하지) 않으면 (문자|메일|이메일|알림|전화|푸시)(?:으로|로|을|를)? (?:알린다|보낸다|알려 ?준다)/);
  if (!m) return undefined;
  const days = ({ "한 주": 7, 일주일: 7, "두 주": 14, 보름: 15, "세 주": 21, "한 달": 30 } as Record<string, number>)[m[1]] ?? parseInt(m[1]);
  const [by, came] = [m[3], { 오지: "온", 들어오지: "들어온", 접속하지: "접속한", 쓰지: "쓴", 이용하지: "이용한" }[m[2]]];
  return { axis: "경계값", note: `${m[1]} 동안 ${m[2]} 않으면 ${josa(by, "으로", "로")} 알림`, ask: `한 번만 보내는지 올 때까지 되풀이하는지에 따라`, points: [
    { label: `${days - 1}일째`, value: `마지막으로 ${came} 뒤 ${days - 1}일`, applies: false, expected: `${josa(by, "이", "가")} 가지 않는다` },
    { label: `${days}일째`, value: `마지막으로 ${came} 뒤 ${days}일`, applies: true, expected: `${josa(by, "이", "가")} 한 번 간다` },
    { label: "그 뒤에도", value: `마지막으로 ${came} 뒤 ${days * 2}일`, applies: true, open: true, expected: "또 보내는지 기록해 PM에게 확인한다" },
    { label: "중간에 다녀감", value: `${days - 1}일째에 다녀감`, applies: true, expected: "처음부터 다시 센다" },
  ] };
}

/** "한 달 동안 돌보지 않은 텃밭은 다른 사람에게 넘긴다" */
function takeOverIdle(text: string): Situations | undefined {
  const m = text.match(/^(한 주|일주일|두 주|보름|한 달|두 달|\d+일) 동안 ([가-힣]+)지 않은 ([가-힣]+)[은는] (?:다른 사람|다음 사람|대기자)에게 (?:넘긴다|준다|넘어간다)/);
  if (!m) return undefined;
  const [, span, act, what] = m;
  return { axis: "정상", note: `${span} 동안 ${act}지 않은 ${what}`, ask: `무엇을 보고 ${act}지 않았다고 치고, 넘기기 전에 언제 알리는지에 따라`, points: [
    { label: "넘기기 전", value: `${span}에서 하루 모자람`, applies: false, expected: "그대로 쓰던 사람의 것이고, 곧 넘어간다고 알린다" },
    { label: "기간이 참", value: `${josa(span, "이", "가")} 지남`, applies: true, expected: `${josa(what, "이", "가")} 넘어가고 두 사람 모두에게 알린다` },
    { label: "마지막 날 돌봄", value: `${span}째 되는 날 다시 ${act}기 시작함`, applies: true, expected: "넘어가지 않고 처음부터 다시 센다" },
    { label: "받을 사람이 없음", value: "기다리는 사람이 없음", applies: true, open: true, expected: "그대로 두는지 비우는지 기록해 PM에게 확인한다" },
  ] };
}

/** "비가 온 날은 물주기 알림을 보내지 않는다" */
function quietOnWeather(text: string): Situations | undefined {
  const m = text.match(/^(비|눈)[가이] (?:온|오는|내린|내리는) 날(?:은|에는) ([가-힣 ]+?)[을를] 보내지 않는다/);
  if (!m) return undefined;
  const [, sky, what] = m;
  return { axis: "정상", note: `${josa(sky, "이", "가")} 온 날의 ${what}`, ask: `얼마나 와야 온 것으로 치고, 어느 곳 날씨를 보는지에 따라`, points: [
    { label: "온 날", value: `알림 시각 전에 ${josa(sky, "이", "가")} 옴`, applies: true, expected: `${josa(what, "이", "가")} 오지 않는다` },
    { label: "오지 않은 날", value: `${josa(sky, "이", "가")} 오지 않음`, applies: true, expected: `${josa(what, "이", "가")} 온다` },
    { label: "보낸 뒤에 옴", value: `알림이 간 뒤 ${josa(sky, "이", "가")} 옴`, applies: true, expected: "이미 간 알림은 그대로이고 다음 알림에 반영한다" },
    { label: "날씨를 모름", value: "날씨를 받아 오지 못함", applies: true, open: true, expected: "보내는지 보내지 않는지 기록해 PM에게 확인한다" },
  ] };
}

/** "씨앗은 한 사람에 세 봉지씩 나눠 준다" */
function giveEach(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[은는] 한 (?:사람|명)(?:에게|에|당) (한|두|세|네|다섯|\d+) ?(개|봉지|장|권|병|상자|잔|벌)씩 (?:나눠 ?준다|나누어 준다|준다)/);
  if (!m) return undefined;
  const words = ["", "한", "두", "세", "네", "다섯"];
  const [, what, count, unit] = m;
  const n = Number(count) || words.indexOf(count);
  return { axis: "경계값", note: `한 사람에 ${n}${unit}씩`, ask: `모자라면 남은 것을 어떻게 나누는지에 따라`, points: [
    { label: "처음 받음", value: "처음 받는 사람", applies: true, expected: `${josa(`${n}${unit}`, "을", "를")} 받고 남은 수가 ${n}${unit} 줄어든다` },
    { label: "다시 받음", value: "이미 받은 사람이 또 받음", applies: false, expected: "이미 받았다고 알리고 주지 않는다" },
    { label: "모자람", value: `${josa(what, "이", "가")} ${n * 2 - 1}${unit} 남았을 때 두 사람이 받음`, applies: true, open: true, expected: `두 번째 사람에게 남은 ${n - 1}${unit}라도 주는지 기록해 PM에게 확인한다` },
    { label: "다 떨어짐", value: `${josa(what, "이", "가")} 하나도 없음`, applies: false, expected: "다 나갔다고 알린다" },
  ] };
}

/** "다음 달 10일까지 낼 수 있다" */
function dueDayOfMonth(text: string): Situations | undefined {
  const m = text.match(/(다음 ?달|이번 ?달|이달|매달|매월|익월) (\d{1,2})일까지(?:만|는)? ([^."]*?) 수 있다\.?$/);
  if (!m) return undefined;
  const [, when, day, act] = m;
  const d = Number(day);
  if (d < 1 || d > 28) return undefined;
  return { axis: "경계값", note: `${when} ${d}일까지`, ask: `${d}일이 쉬는 날이면 언제까지인지에 따라`, points: [
    { label: "마지막 날", value: `${when} ${d}일 23:59`, applies: true, expected: `${act} 수 있다` },
    { label: "하루 지남", value: `${when} ${d + 1}일 00:00`, applies: false, expected: `${act} 수 없고 끝났다고 알린다` },
    { label: "쉬는 날", value: `${when} ${josa(`${d}일`, "이", "가")} 일요일`, applies: true, open: true, expected: "그날까지인지 다음 날까지인지 기록해 PM에게 확인한다" },
    { label: "해를 넘김", value: `12월에 본 ${when} ${d}일`, applies: true, expected: "몇 월 며칠인지 연도까지 바르게 보인다" },
  ] };
}

/** "단골 트럭이 근처에 오면 알려 준다" */
function nearFavorite(text: string): Situations | undefined {
  const m = text.match(/^((?:단골|즐겨찾는|찜한|좋아하는) [가-힣]+)[이가] (?:근처|가까이|주변)에 (?:오면|있으면|열면) (?:알려 ?준다|알린다|알림을 보낸다)/);
  if (!m) return undefined;
  const what = m[1];
  return { axis: "정상", note: `${josa(what, "이", "가")} 근처에 옴`, ask: `근처가 몇 m까지이고 하루에 몇 번까지 알리는지에 따라`, points: [
    { label: "근처에 옴", value: `${josa(what, "이", "가")} 근처에 옴`, applies: true, expected: "알림이 한 번 온다" },
    { label: "들락날락함", value: `${josa(what, "이", "가")} 근처를 여러 번 드나듦`, applies: true, open: true, expected: "올 때마다 알리는지 기록해 PM에게 확인한다" },
    { label: "아닌 것", value: `${what.split(" ")[0]}이 아닌 ${josa(what.split(" ")[1], "이", "가")} 근처에 옴`, applies: false, expected: "알림이 오지 않는다" },
    { label: "위치를 끔", value: "위치 권한을 끔", applies: false, expected: "알 수 없다고 알리고 권한을 켜는 길을 보여 준다" },
  ] };
}

/** "트럭이 자리를 옮기면 지도에서 바로 바뀐다" */
function movesOnMap(text: string): Situations | undefined {
  const m = text.match(/^([가-힣 ]+?)[이가] (?:자리를 |위치를 )?(?:옮기면|움직이면|이동하면) 지도에(?:서|도) (?:바로 |곧 )?(?:바뀐다|따라 움직인다|반영된다)/);
  if (!m) return undefined;
  const what = m[1];
  return { axis: "정상", note: `옮긴 ${josa(what, "을", "를")} 지도에 반영`, ask: `몇 초 안에 바뀌어야 하고, 연결이 끊긴 동안에는 무엇을 보여 주는지에 따라`, points: [
    { label: "지도를 켜 둔 채", value: `지도를 켜 둔 채 ${josa(what, "이", "가")} 옮김`, applies: true, expected: "새로 열지 않아도 새 자리로 바뀌고 옛 자리에는 남지 않는다" },
    { label: "가는 길을 보던 중", value: `가는 길을 보는데 ${josa(what, "이", "가")} 옮김`, applies: true, expected: "옮겼다고 알리고 새 자리로 길을 다시 찾는다" },
    { label: "연결이 끊김", value: `연결이 끊긴 사이 ${josa(what, "이", "가")} 옮김`, applies: true, expected: "언제 본 자리인지 보이고, 다시 이어지면 새 자리가 나온다" },
    { label: "화면 밖으로 감", value: `${josa(what, "이", "가")} 보이는 지도 밖으로 옮김`, applies: true, open: true, expected: "사라지는지 어디로 갔는지 알리는지 기록해 PM에게 확인한다" },
  ] };
}

/** "재료가 떨어지면 메뉴가 저절로 닫힌다" */
function closeWhenOut(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[이가] (?:떨어지면|다 떨어지면|없으면|바닥나면) (?:그 )?([가-힣]+)[이가] (?:저절로|자동으로) (?:닫힌다|내려간다|품절된다|꺼진다)/);
  if (!m) return undefined;
  const [, stock, what] = m;
  return { axis: "정상", note: `${josa(stock, "이", "가")} 떨어진 ${what}`, ask: `이미 담아 둔 것과 다시 채웠을 때 여는 것을 누가 하는지에 따라`, points: [
    { label: "마지막 하나를 팖", value: `마지막 ${josa(stock, "을", "를")} 씀`, applies: true, expected: `${josa(what, "이", "가")} 닫히고 다 팔렸다고 보인다` },
    { label: "담아 둔 채 떨어짐", value: `${josa(what, "을", "를")} 담아 둔 사이 ${josa(stock, "이", "가")} 떨어짐`, applies: false, expected: "돈을 내기 전에 다 팔렸다고 알리고 돈이 나가지 않는다" },
    { label: "둘이 함께 주문", value: `마지막 하나를 두 사람이 함께 주문`, applies: true, expected: "한 사람만 되고 다른 사람은 다 팔렸다고 안다" },
    { label: "다시 채움", value: `${josa(stock, "을", "를")} 다시 채움`, applies: true, open: true, expected: "저절로 열리는지 직접 열어야 하는지 기록해 PM에게 확인한다" },
  ] };
}

/** "다 되면 진동으로 알려 준다" */
function buzzWhenReady(text: string): Situations | undefined {
  const m = text.match(/^(?:음식이 |주문이 |메뉴가 |[가-힣]+[이가] )?다 되면 (진동|소리|알림|문자|벨)(?:으로|로)?(?:을|를)? (?:알려 ?준다|알린다|울린다|보낸다|보내 ?준다)/);
  if (!m) return undefined;
  const by = m[1];
  return { axis: "정상", note: `다 됐을 때 ${josa(by, "으로", "로")} 알림`, ask: `받지 못했을 때 몇 번까지 다시 알리는지에 따라`, points: [
    { label: "화면이 꺼짐", value: "휴대폰 화면이 꺼져 있음", applies: true, expected: `${josa(by, "이", "가")} 오고 눌러서 어느 주문인지 볼 수 있다` },
    { label: "방해 금지", value: "방해 금지나 무음 모드", applies: true, expected: `${josa(by, "이", "가")} 오지 않아도 앱을 열면 다 됐다고 보인다` },
    { label: "둘을 주문", value: "두 건을 주문하고 하나만 다 됨", applies: true, expected: "다 된 것만 알리고 어느 것인지 보인다" },
    { label: "잘못 누름", value: "다 됐다고 잘못 누르고 되돌림", applies: true, open: true, expected: "이미 간 알림을 어떻게 바로잡는지 기록해 PM에게 확인한다" },
  ] };
}

/** "하루 매출을 저녁에 정리해서 보내 준다" */
function dailyDigest(text: string): Situations | undefined {
  const m = text.match(/^하루 ([가-힣]+)[을를] (저녁|밤|아침|다음 날|자정)에 (?:정리해서?|모아서?) (?:보내 ?준다|알려 ?준다|보여 ?준다)/);
  if (!m) return undefined;
  const [, what, when] = m;
  return { axis: "정상", note: `하루 ${what} 정리`, ask: `몇 시에 보내고, 보낸 뒤에 생긴 것은 어느 날에 넣는지에 따라`, points: [
    { label: "보통 날", value: `${josa(what, "이", "가")} 3건 있는 날`, applies: true, expected: `${when}에 한 번 오고 3건을 더한 값과 같다` },
    { label: "하나도 없음", value: `${josa(what, "이", "가")} 없는 날`, applies: true, open: true, expected: "0원이라고 보내는지 보내지 않는지 기록해 PM에게 확인한다" },
    { label: "취소가 있음", value: "3건 가운데 1건을 취소", applies: true, expected: "취소한 것을 빼고 셈하고 취소가 있었다고 보인다" },
    { label: "자정을 넘김", value: `밤 11시 59분과 0시 1분의 ${what}`, applies: true, expected: "서로 다른 날에 들어가고 빠지거나 두 번 세지 않는다" },
  ] };
}

/** "때밀이는 순서대로 부른다" */
function callInTurn(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (?:온 |접수한 |기다린 )?순서대로 (?:부른다|불러 ?준다|안내한다|받는다)/);
  if (!m) return undefined;
  const what = m[1];
  return { axis: "정상", note: `${what} 순서`, ask: `순서를 바꾸거나 양보할 수 있는지에 따라`, points: [
    { label: "세 명이 기다림", value: "세 명이 차례로 신청", applies: true, expected: "신청한 순서대로 부르고 앞에 몇 명인지 보인다" },
    { label: "동시에 신청", value: "두 사람이 같은 때에 신청", applies: true, expected: "두 사람의 번호가 겹치지 않는다" },
    { label: "앞사람이 취소", value: "앞에 있던 사람이 취소", applies: true, expected: "순서가 하나 당겨지고 바로 보인다" },
    { label: "두 번 신청", value: "기다리는 사람이 또 신청", applies: false, expected: "이미 기다리고 있다고 알리고 번호를 더 주지 않는다" },
  ] };
}

/** "불러도 오지 않으면 다음 사람으로 넘어간다" */
function skipNoShow(text: string): Situations | undefined {
  const m = text.match(/(?:불러도|호출해도|불렀는데) (?:오지|대답하지|나타나지) 않으면 (?:다음 (?:사람|손님|차례|번호)(?:으로|로)|다음으로) (?:넘어간다|넘긴다)/);
  if (!m) return undefined;
  return { axis: "정상", note: "불러도 오지 않은 사람", ask: `몇 분을 기다리고, 늦게 온 사람은 몇 번째로 넣는지에 따라`, points: [
    { label: "부른 뒤 바로 옴", value: "부르고 1분 안에 옴", applies: true, expected: "그 사람 차례가 그대로다" },
    { label: "끝내 오지 않음", value: "정한 시간이 지나도 오지 않음", applies: true, expected: "다음 사람을 부르고, 넘어갔다고 두 사람 모두에게 알린다" },
    { label: "넘어간 뒤에 옴", value: "다음 사람을 부른 뒤에 옴", applies: true, open: true, expected: "맨 뒤로 가는지 바로 다음인지 기록해 PM에게 확인한다" },
    { label: "뒤에 아무도 없음", value: "기다리는 사람이 한 명뿐인데 오지 않음", applies: true, expected: "멈추거나 오류가 나지 않고 기다리는 사람이 없다고 보인다" },
  ] };
}

/** "쉬는 날만큼 정기권 날짜를 늘려 준다" */
function extendByClosed(text: string): Situations | undefined {
  const m = text.match(/^(?:쉬는|문 닫은|휴무|쉰) ?(?:날|일)만큼 ([가-힣]+)(?: (?:날짜|기간))?[을를] (?:늘려 ?준다|늘린다|연장한다|연장해 ?준다)/);
  if (!m) return undefined;
  const what = m[1];
  return { axis: "정상", note: `쉰 날만큼 늘어나는 ${what}`, ask: `정해진 쉬는 날도 넣는지, 이미 끝난 것도 늘려 주는지에 따라`, points: [
    { label: "이틀 쉼", value: `10월 31일에 끝나는 ${what}, 이틀 쉼`, applies: true, expected: "11월 2일까지로 늘고 늘었다고 알린다" },
    { label: "쉰 뒤에 삼", value: `쉬는 날이 지난 뒤에 산 ${what}`, applies: false, expected: "날짜가 늘지 않는다" },
    { label: "쉬는 날에 끝남", value: `쉬는 첫날에 끝나는 ${what}`, applies: true, expected: "쉰 날만큼 늘어 다시 여는 날에 쓸 수 있다" },
    { label: "쉬기로 했다가 엶", value: "쉰다고 했다가 취소하고 엶", applies: true, open: true, expected: "늘린 날을 되돌리는지 기록해 PM에게 확인한다" },
  ] };
}

/** "이번 주 할인은 토요일까지 받을 수 있다" */
function untilWeekday(text: string): Situations | undefined {
  // "토요일 오후 6시까지"처럼 시각이 있으면 그 시각으로 나눈다
  const m = !/\d/.test(text) && text.match(/(?:(월|화|수|목|금|토|일)요일부터 )?(월|화|수|목|금|토|일)요일까지(?:만|는)? (?!.*(?:않으면|못하면))[^."]*(?:다|요)[.\s]*$/);
  if (!m) return undefined;
  const week = "일월화수목금토";
  const near = (d: string, by: number) => week[(week.indexOf(d) + by + 7) % 7] + "요일";
  const from = m[1] ?? near(m[2], -1)[0];
  const last = m[2] + "요일";
  return { axis: "정상", note: m[1] ? `${m[1]}요일부터 ${last}까지` : `${last}까지`, ask: `${last} 몇 시에 끝나는지, 그날이 쉬는 날이면 언제까지인지에 따라`, points: [
    { label: m[1] ? "첫날" : "하루 전", value: `${from}요일`, applies: true, expected: "할 수 있다" },
    { label: "마지막 날 끝", value: `${last} 밤 11시 59분`, applies: true, open: true, expected: "할 수 있다. 문을 닫는 시각에 끝난다면 그 시각을 PM에게 확인한다" },
    { label: "지난 뒤", value: `${near(m[2], 1)} 0시 1분`, applies: false, expected: "할 수 없고 끝났다고 알린다" },
    { label: "시작한 채로 넘김", value: `${last} 밤 11시 59분에 열어 두고 0시가 지나 누름`, applies: false, expected: "끝났다고 알리고 처리되지 않는다" },
  ] };
}

/** "시력 검사는 평일에만 예약할 수 있다" */
function onlyOnDays(text: string): Situations | undefined {
  const m = !/\d/.test(text) && text.match(/^([가-힣 ]+?)[은는] (평일|주말|[월화수목금토일]요일)에만 ([가-힣 ]*?)(?:할 수 있|받을 수 있|쓸 수 있|열|연다|엽니다|가능|운영|한다|된다|합니다|됩니다)/);
  if (!m) return undefined;
  const [, what, day] = m;
  const week = "월화수목금토일";
  const [first, last, out, back] = day === "평일" ? ["월요일", "금요일", "토요일", "일요일"] : day === "주말" ? ["토요일", "일요일", "월요일", "금요일"] : [day, day, week[(week.indexOf(day[0]) + 1) % 7] + "요일", week[(week.indexOf(day[0]) + 6) % 7] + "요일"];
  const can = first === last ? first : first + "과 " + last;
  return { axis: "정상", note: `${day}에만 되는 ${what}`, ask: `${day === "주말" ? "평일이 쉬는 날일 때도 되는지" : `${day}이 쉬는 날이면 어떻게 하는지`}에 따라`, points: [
    { label: "되는 날", value: `${can}을 고름`, applies: true, expected: "할 수 있다" },
    { label: "안 되는 날", value: `${out}과 ${back}을 고름`, applies: false, expected: "고를 수 없고, 언제 되는지 보인다" },
    { label: "쉬는 날", value: day === "주말" ? "쉬는 날인 월요일을 고름" : `쉬는 날인 ${first}을 고름`, applies: true, open: true, expected: "되는지 안 되는지 기록해 PM에게 확인한다" },
    { label: "안 되는 날에 신청", value: `${out}에 앱을 열어 ${first}을 고름`, applies: true, expected: "신청하는 날이 아니라 고른 날을 본다. 할 수 있다" },
  ] };
}

/** "콘택트렌즈는 도수가 없어도 처음에는 상담을 받아야 살 수 있다" */
function firstNeedsTalk(text: string): Situations | undefined {
  const m = text.match(/^([가-힣]+)[은는] (?:[^."]+ )?처음(?:에는|엔|이면|은) (상담|검사|교육|설명|진료|안내)[을를] (?:받아야|들어야) (살|쓸|빌릴|이용할|신청할|예약할) 수 있/);
  if (!m) return undefined;
  const [, what, talk, act] = m;
  const did = ({ 살: "사려", 쓸: "쓰려", 빌릴: "빌리려" } as Record<string, string>)[act] ?? act.replace("할", "하려");
  return { axis: "정상", note: `처음 ${did}는 사람의 ${talk}`, ask: `예전에 다른 곳에서 받은 ${talk}도 인정하는지, 얼마 뒤에 다시 받아야 하는지에 따라`, points: [
    { label: "받지 않음", value: `${talk} 기록이 없는 사람이 ${what}를 고름`.replace(/([가-힣])를 고름/, (_, c: string) => c + ((c.charCodeAt(0) - 0xac00) % 28 ? "을" : "를") + " 고름"), applies: false, expected: `먼저 ${talk}부터 받아야 한다고 알리고 어디서 받는지 보인다` },
    { label: "받은 뒤", value: `${talk}을 마친 뒤 다시 고름`.replace(/([가-힣])을 마친/, (_, c: string) => c + ((c.charCodeAt(0) - 0xac00) % 28 ? "을" : "를") + " 마친"), applies: true, expected: `${act} 수 있다` },
    { label: "두 번째", value: "두 번째로 고름", applies: true, expected: `${talk} 없이 바로 ${act} 수 있다` },
    { label: "신청만 함", value: `${talk} 날짜만 잡고 아직 받지 않음`, applies: false, expected: `아직 ${act} 수 없고, 잡아 둔 날짜가 보인다` },
  ] };
}

/** "부러진 안경은 사진을 올리면 고칠 수 있는지 알려 준다" */
function answerFromPhoto(text: string): Situations | undefined {
  const m = text.match(/^(?:([가-힣 ]+?)[은는] )?사진을 (?:올리면|보내면|찍어 올리면) (.+?(?:는지|은지|ㄴ지|인지|비용|가격|값)(?:을|를)?) (?:알려|답해|봐) ?(?:준다|줍니다)/);
  if (!m) return undefined;
  return { axis: "정상", note: `${m[1] ? m[1] + " " : ""}사진으로 물어보기`, ask: `얼마 안에 답하는지, 사진으로 본 답과 실제가 다르면 어떻게 하는지에 따라`, points: [
    { label: "잘 보이는 사진", value: "밝은 곳에서 찍은 사진 한 장", applies: true, expected: "올라간 사진이 보이고 답이 오면 알 수 있다" },
    { label: "흐린 사진", value: "흔들리거나 어두운 사진", applies: true, expected: "다시 찍어 달라고 알린다. 잘못된 답을 주지 않는다" },
    { label: "사진이 아님", value: "동영상이나 PDF", applies: false, expected: "올릴 수 없고 어떤 파일이 되는지 알린다" },
    { label: "답이 오기 전에 바꿈", value: "답을 받기 전에 다른 사진으로 바꿈", applies: true, expected: "새 사진을 보고 답한다. 앞 사진의 답과 섞이지 않는다" },
  ] };
}

/** "가족의 도수도 함께 저장할 수 있다" */
function keepForFamily(text: string): Situations | undefined {
  const m = text.match(/^(?:가족|아이|부모님|식구)(?:의)? ([가-힣]+)도 (?:함께 |같이 )?(저장할|적어 둘|등록할|관리할|볼) 수 있/);
  if (!m) return undefined;
  const [, what, act] = m;
  return { axis: "정상", note: `가족의 ${what}`, ask: `몇 명까지 되는지, 가족 본인의 동의를 받는지에 따라`, points: [
    { label: "두 사람", value: `나와 가족 한 명의 ${what}`, applies: true, expected: "이름이 나뉘어 보이고 서로 섞이지 않는다" },
    { label: "이름이 같음", value: "이름이 같은 가족 두 명", applies: true, expected: "어느 쪽인지 가려 볼 수 있다" },
    { label: "고른 사람", value: `가족을 고른 채 ${what}를 고침`.replace(/([가-힣])를 고침/, (_, c: string) => c + ((c.charCodeAt(0) - 0xac00) % 28 ? "을" : "를") + " 고침"), applies: true, expected: "그 가족의 것만 바뀌고 내 것은 그대로다" },
    { label: "가족을 지움", value: "가족 한 명을 지움", applies: true, open: true, expected: "그 사람의 것만 지워지고, 지난 주문에 남는지 기록해 PM에게 확인한다" },
  ] };
}

/** "토요일까지 돌려주지 않으면 연체료가 붙는다" */
function missedWeekday(text: string): Situations | undefined {
  const m = !/오전|오후|\d+시/.test(text) && text.match(/(월|화|수|목|금|토|일)요일까지 ([^.,"]*?(?:않으면|못하면|없으면|(?<![가-힣])안 [가-힣]+면))/);
  if (!m) return undefined;
  const last = m[1] + "요일";
  const next = "월화수목금토일"[("월화수목금토일".indexOf(m[1]) + 1) % 7] + "요일";
  return { axis: "정상", note: `${last}까지 ${m[2]}`, ask: `${last} 몇 시까지 하면 되는지, 그날이 쉬는 날이면 언제까지인지에 따라`, points: [
    { label: "마지막 날 끝", value: `${last} 밤 11시 59분에 함`, applies: false, open: true, expected: "기한 안이므로 일어나지 않는다. 문을 닫는 시각이 기한이면 그 시각을 PM에게 확인한다" },
    { label: "지난 직후", value: `${next} 0시 1분까지 하지 않음`, applies: true, expected: "그 일이 일어나고 당사자가 알 수 있다" },
    { label: "지난 뒤에 함", value: `${next}에 뒤늦게 함`, applies: true, expected: "그 일은 그대로 남고, 더 늘어나지는 않는다" },
    { label: "미리 함", value: "며칠 전에 이미 함", applies: false, expected: "기한이 지나도 일어나지 않는다" },
  ] };
}

/** "전동 공구는 안전 영상을 끝까지 봐야 빌릴 수 있다" */
function watchToEnd(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+ )?(영상|동영상|강의)[을를] (?:끝까지|모두|다) (?:봐야|보아야|들어야) ([가-힣]+) 수 있/);
  if (!m) return undefined;
  const act = m[3];
  return { axis: "정상", note: `${m[1] ?? ""}${m[2]}을 끝까지 봤는지`, ask: `한 번 보면 계속 인정하는지, 빠르게 돌려 봐도 되는지에 따라`, points: [
    { label: "끝까지 봄", value: "처음부터 끝까지 봄", applies: true, expected: `바로 ${act} 수 있다` },
    { label: "앞으로 넘김", value: "재생 막대를 끝으로 끌어다 놓음", applies: false, expected: "본 것으로 치지 않고, 남은 시간이 보인다" },
    { label: "중간에 나감", value: "절반쯤 보다가 앱을 닫고 다시 엶", applies: false, expected: "보던 곳부터 이어서 볼 수 있다" },
    { label: "다른 앱을 봄", value: "영상을 틀어 둔 채 다른 앱으로 감", applies: false, open: true, expected: "멈추는지 계속 흐르는지 기록해 PM에게 확인한다" },
  ] };
}

/** "고장 난 채로 돌려주면 수리비를 청구한다" */
function payForDamage(text: string): Situations | undefined {
  const m = text.match(/(고장 난|고장 낸|망가진|깨진|파손된) (?:채로?|상태로) (?:돌려주면|반납하면) ([가-힣]+)[을를] (?:청구한다|받는다|물린다|내야 한다)/);
  if (!m) return undefined;
  const what = m[2];
  return { axis: "정상", note: `${m[1]} 것을 돌려줬을 때의 ${what}`, ask: `누가 어떻게 판단하는지, 원래 고장 나 있었다고 하면 어떻게 하는지에 따라`, points: [
    { label: "멀쩡함", value: "멀쩡한 채로 돌려줌", applies: false, expected: `${what}가 없다`.replace(/([가-힣])가 없다/, (_, c: string) => c + ((c.charCodeAt(0) - 0xac00) % 28 ? "이" : "가") + " 없다") },
    { label: "고장 남", value: `${m[1]} 채로 돌려줌`, applies: true, expected: "금액과 까닭을 돈을 내기 전에 볼 수 있다" },
    { label: "돌려준 뒤에 알게 됨", value: "반납이 끝난 다음 날 고장을 찾음", applies: true, open: true, expected: "뒤늦게도 청구하는지 기록해 PM에게 확인한다" },
    { label: "내지 않음", value: "청구한 돈을 내지 않고 또 빌리려 함", applies: false, expected: "먼저 내야 한다고 알리고 내는 곳으로 보낸다" },
  ] };
}

/** "무인 반납함에 넣으면 문이 닫힐 때 반납이 끝난다" */
function endsWhenShut(text: string): Situations | undefined {
  const m = text.match(/(반납함|보관함|사물함|수거함)에 넣으면 문이? (?:닫힐 때|닫히면|닫혀야) ([가-힣]+)[이가] (?:끝난다|된다|완료된다)/);
  if (!m) return undefined;
  const what = m[2];
  return { axis: "정상", note: `${m[1]} 문이 닫혔는지`, ask: `문을 닫았는데 비어 있으면 어떻게 아는지에 따라`, points: [
    { label: "닫음", value: "넣고 문을 닫음", applies: true, expected: `${what} 시각이 남고 바로 알림이 온다` },
    { label: "닫지 않음", value: "넣기만 하고 문을 열어 둔 채 감", applies: false, expected: `${what}된 것으로 치지 않고 문을 닫으라고 알린다` },
    { label: "빈 채로 닫음", value: "아무것도 넣지 않고 문을 닫음", applies: false, open: true, expected: `${what}된 것으로 치는지 기록해 PM에게 확인한다` },
    { label: "인터넷이 끊김", value: "문을 닫는 순간 반납함의 인터넷이 끊김", applies: true, expected: "다시 이어지면 문을 닫은 시각으로 남는다" },
  ] };
}

/** "빌린 공구를 다른 사람에게 넘길 수 없다" */
function noHandOver(text: string): Situations | undefined {
  const m = text.match(/^(빌린|예약한|산|구매한|받은) ([가-힣]+)[을를은는] (?:다른 사람|남|친구|타인)에게 (?:넘길|줄|양도할|빌려줄|팔) 수 없/);
  if (!m) return undefined;
  const [, got, what] = m;
  return { axis: "정상", note: `${got} ${what} 넘기기`, ask: `가족에게도 안 되는지, 어떻게 알아내는지에 따라`, points: [
    { label: "넘기는 버튼", value: `${got} ${what}의 상세 화면을 엶`, applies: false, expected: "넘기거나 받는 사람을 바꾸는 버튼이 없다" },
    { label: "다른 사람이 씀", value: `${got} 사람의 화면을 캡처해 다른 사람이 보여 줌`, applies: false, expected: "본인이 아니라고 알 수 있고 받아 주지 않는다" },
    { label: "이름을 바꿈", value: "내 정보에서 이름과 전화번호를 다른 사람 것으로 바꿈", applies: false, open: true, expected: "이미 있는 건의 이름은 바뀌지 않는지 기록해 PM에게 확인한다" },
    { label: "본인이 씀", value: "본인이 직접 보여 줌", applies: true, expected: "그대로 쓸 수 있다" },
  ] };
}

/** "결제 금액이 0원이면 결제 단계를 건너뛴다" */
function zero(text: string): Situations | undefined {
  const m = text.match(/((?:[가-힣]+\s)?[가-힣]+)[이가]\s*0\s*(원|개|건|점|명|매|회|장)(?:이면|일 때|이 되면|인 경우)/);
  if (!m) return undefined;
  return { axis: "경계값", note: `${m[1]} 0${m[2]}`, points: [{ label: `0${m[2]}`, value: `${m[1]} 0${m[2]}`, applies: true }, { label: `1${m[2]}`, value: `${m[1]} 1${m[2]}`, applies: false }] };
}

/** "사용량이 80%와 100%에 도달하면 문자를 보낸다": 닿을 때마다 한 번씩 */
function thresholds(text: string): Situations | undefined {
  const m = text.match(/(\d[\d,.]*\s*(?:%|GB|MB|원|점|회|건|명))((?:\s*(?:와|과|,|·|및)\s*\d[\d,.]*\s*(?:%|GB|MB|원|점|회|건|명))*)에\s*(?:도달|이르)[가-힣]*면\s*,?\s*([^.]+)/);
  if (!m) return undefined;
  const marks = [m[1], ...(m[2].match(/\d[\d,.]*\s*(?:%|GB|MB|원|점|회|건|명)/g) ?? [])].map((x) => x.replace(/\s+/g, ""));
  const act = m[3].trim();
  return { axis: "경계값", note: `${marks.join(", ")} 도달`, points: [
    { label: `${marks[0]} 직전`, value: `${marks[0]}에 조금 못 미친 상태`, applies: false },
    ...marks.map((x) => ({ label: `${x} 도달`, value: `${x}에 막 닿은 상태`, applies: true, expected: `한 번 일어난다: ${act}` })),
    { label: "넘긴 뒤 계속", value: `${marks[0]}를 넘긴 채 조금 더 늘어난 상태`, applies: false, expected: "같은 기준으로 다시 일어나지 않는다" },
    ...(marks.length > 1 ? [{ label: "한 번에 여러 기준을 넘김", value: `${marks[0]} 아래에서 한 번에 ${marks.at(-1)}까지 늘어난 상태`, applies: true, expected: "겹치거나 빠지지 않는다. 마지막 기준만인지 기준마다인지 기록한다(정해지지 않았으면 PM 확인)" }] : []),
  ] };
}

/** "목표 금액을 달성하면 마감한다", "정원이 차면": 모자람 · 꼭 맞음 · 넘음 */
function reached(text: string): Situations | undefined {
  const goal = text.match(/((?:목표|정원|모집|한도|기준)[가-힣]*(?:\s[가-힣]{1,6})?)[을를이가에]\s*(?:모두 |다 )?(?:달성|도달|채우|채워지|차|다다르)[가-힣]*면/)?.[1];
  if (!goal) return undefined;
  return { axis: "경계값", note: `${goal} 도달`, points: [["1 모자란 상태", false], ["꼭 맞는 상태", true], ["한 번에 넘긴 상태", true]].map(([v, applies]) => ({ label: `${goal} ${v}`, value: `${goal}에 ${v}`, applies: !!applies })) };
}

/** "최저 낙찰가에 도달하지 못하면 유찰된다" */
function unreached(text: string): Situations | undefined {
  const goal = text.match(/((?:[가-힣]+\s)?(?:목표|최저|최소|기준|희망|내정|예정|정원|한도)[가-힣]*(?:\s[가-힣]{1,6})?)에\s*(?:도달하지|이르지|미치지|다다르지|못 ?미치)[가-힣 ]*면/)?.[1];
  if (!goal) return undefined;
  return { axis: "경계값", note: `${goal}에 못 미침`, points: [["조금 모자란 상태", true], ["꼭 맞는 상태", false], ["넘긴 상태", false]].map(([v, applies]) => ({ label: `${goal} ${v}`, value: `${v === "넘긴 상태" ? josa(goal, "을", "를") : `${goal}에`} ${v}`, applies: !!applies })) };
}

/** "마감 5분 전에 입찰이 들어오면 마감이 5분 연장된다": 그 시간 안에 들어온 것만 */
function lastMinutes(text: string): Situations | undefined {
  const m = text.match(/(마감|종료|시작|출발|만료|경매 종료)\s*(\d+)\s*(분|시간|일)\s*(?:전|이내|안)에\s+([^.,]*?(?:들어오|있으|생기|발생하|접수되|바뀌|변경되|취소하|취소되)면)\s*,?\s*([^.]+)/);
  if (!m) return undefined;
  const [, end, n, unit, , then] = m;
  const step = { 분: "1초", 시간: "1분", 일: "1시간" }[unit]!;
  return { axis: "경계값", note: `${end} ${n}${unit} 전`, points: [
    { label: `${end} ${n}${unit} 전보다 이름`, value: `${end} ${n}${unit} ${step} 전`, applies: false },
    { label: `${end} ${n}${unit} 전`, value: `정확히 ${end} ${n}${unit} 전`, applies: true },
    { label: `${end} 직전`, value: `${end} ${step} 전`, applies: true },
    { label: `${end} 뒤`, value: `${end} ${step} 뒤`, applies: false, expected: `이미 ${josa(end, "이", "가")} 지나 일어나지 않는다` },
    ...(/연장|늘어/.test(then) ? [{ label: "늘어난 시간 안에서 다시", value: `한 번 늘어난 뒤, 새 ${end} ${step} 전`, applies: true, expected: `새 ${end} 시각을 기준으로 다시 늘어난다(횟수 제한이 있으면 그 안에서)` }] : []),
  ] };
}

/** "잔여 연차보다 많이 신청하면": 모자람 · 같음 · 넘음 */
function relative(text: string): Situations | undefined {
  const m = text.match(/(?:([가-힣A-Za-z]+)\s)?([가-힣A-Za-z]+)보다\s*(많[가-힣]*|크[가-힣]*|큰|높[가-힣]*|길[가-힣]*|늦[가-힣]*|적[가-힣]*|작[가-힣]*|낮[가-힣]*|짧[가-힣]*|이르[가-힣]*|빠르[가-힣]*)([^.]*)/);
  // "하면"이나 "할 수 없다"가 있어야 기준이다 ("전보다 빠르게 보여 준다"는 아니다)
  if (!m || !/(면(?=[\s,]|$)|수 없)/.test(m[3] + m[4]) || /^(이전|기존|전|평소|무엇|누구)$/.test(m[2])) return undefined;
  const base = [m[1] && !/[이가은는을를의에도]$/.test(m[1]) ? m[1] : "", m[2]].filter(Boolean).join(" ");
  const over = MORE.test(m[3]);
  const [less, more] = TIMELY.test(m[3]) ? /(일|날|날짜)$/.test(base) ? ["하루 이른 값", "하루 늦은 값"] : ["1분 이른 값", "1분 늦은 값"] : ["조금 적은 값", "조금 많은 값"];
  const all = [{ v: less, side: -1 }, { v: "같은 값", side: 0 }, { v: more, side: 1 }];
  return { axis: "경계값", note: `${base}보다 ${over ? "큼" : "작음"}`, points: all.map(({ v, side }) => ({ label: `${side ? `${base}보다` : josa(base, "과", "와")} ${v}`, value: `${side ? `${base}보다` : josa(base, "과", "와")} ${v}`, applies: over ? side > 0 : side < 0 })) };
}

/** "현재 재고를 초과할 수 없다", "안전 재고 이하로 떨어지면": 숫자 대신 이름으로 적힌 한도 */
function limit(text: string): Situations | undefined {
  const a = text.match(/(?:([가-힣A-Za-z]+)\s)?([가-힣A-Za-z]+)[을를]\s*(초과|넘)(?:하면|으면|할 수 없|을 수 없|하지 (?:않|못)|지 (?:않|못))/);
  const b = a ? null : text.match(/(?:([가-힣A-Za-z]+)\s)?([가-힣A-Za-z]+)\s+(이하|이상|미만|초과)(?=(?:으?로|이|가|인|일|면|하|되)[^.]*(?:면[\s,]|수 없))/);
  const m = a ?? b;
  if (!m || /^(그|더|둘|하나|셋|절반|조금)$|(개|명|번|가지|건)$/.test(m[2])) return undefined;
  const base = [m[1] && !/[이가은는을를의에도]$/.test(m[1]) ? m[1] : "", m[2]].filter(Boolean).join(" ");
  const word = a ? "초과" : m[3];
  const hit = (side: number) => (word === "초과" ? side > 0 : word === "이상" ? side >= 0 : word === "이하" ? side <= 0 : side < 0);
  return { axis: "경계값", note: `${base} ${word}`, points: ["보다 1 적은 값", "", "보다 1 많은 값"].map((v, i) => { const value = v ? base + v : `${josa(base, "과", "와")} 같은 값`; return { label: value, value, applies: hit(i - 1) }; }) };
}

/** "시작일 전날까지 취소할 수 있다" */
function eve(text: string): Situations | undefined {
  const m = text.match(/([가-힣]*(?:일|날짜))\s*(전날|당일)\s*(까지|부터)/);
  if (!m) return undefined;
  const [, day, which, dir] = m;
  const next = which === "전날" ? `${day} 당일` : `${day} 다음 날`;
  const before = which === "전날" ? `${day} 이틀 전` : `${day} 전날`;
  const at = `${day} ${which}`;
  const points = dir === "까지"
    ? [{ v: `${at} 23:59`, ok: true }, { v: `${next} 00:00`, ok: false }]
    : [{ v: `${before} 23:59`, ok: false }, { v: `${at} 00:00`, ok: true }];
  const rule = `${at}${dir}`;
  return { axis: "경계값", note: rule, ask: `"${rule}"를 벗어나면(예: ${points.find((p) => !p.ok)!.v})`, points: points.map((p) => ({ label: `${rule} (${p.v})`, value: p.v, applies: p.ok })) };
}

/** "첫 결재 전까지만 회수할 수 있다", "발송 전까지 취소할 수 있다": 날짜가 아니라 일을 기준으로 한 기한 */
function untilEvent(text: string): Situations | undefined {
  const m = text.match(/(?:^|[은는이가을를]\s)([가-힣]+(?:\s[가-힣]+)?)\s전까지(?:만|는)?\s[^.]*수 있/);
  // "주소를 바꾸는 것은 출발 전까지만"에서는 앞의 "것은"을 뺀 "출발"이 때다
  const event = m?.[1].replace(/^(?:것|일)[은는이가]\s/, "") ?? "";
  if (!event || /\d|"/.test(text) || /[은는이가을를]\s/.test(event)) return undefined;
  return { axis: "경계값", note: `${event} 전까지`, ask: `"${event} 전까지"를 벗어나면(예: ${event} 뒤)`, points: [
    { label: `${event} 직전`, value: `${josa(event, "이", "가")} 일어나기 직전 상태`, applies: true },
    { label: `${event} 뒤`, value: `${josa(event, "이", "가")} 끝난 직후 상태`, applies: false },
    { label: `화면을 연 사이에 ${event}`, value: `화면을 열어 둔 사이에 ${josa(event, "이", "가")} 끝난 상태`, applies: false },
  ] };
}

/** "이미 신청한 날짜와 겹치면 신청할 수 없다" */
function overlap(text: string): Situations | undefined {
  if (!/(날짜|기간|시간|일정|예약)[^.]*겹치(면|는)/.test(text)) return undefined;
  // 하루 안의 시각이 겹치는 것은 기간이 아니라 시각으로 적어야 따라 할 수 있다
  if (/시간(?:에|이|대)/.test(text) && !/날짜|기간/.test(text)) return { axis: "경계값", note: "겹침 · 맞닿음 (이미 10:00~11:00이 있음)", points: [
    { label: "1분만 겹침", value: "10:59~12:00", applies: true },
    { label: "안에 들어감", value: "10:15~10:45", applies: true },
    { label: "똑같은 시간", value: "10:00~11:00", applies: true },
    { label: "바로 이어짐", value: "11:00~12:00", applies: false },
  ] };
  return { axis: "경계값", note: "겹침 · 맞닿음", points: [
    { label: "앞부분만 겹침", value: "기존 기간의 첫날에 끝나는 기간", applies: true },
    { label: "안에 들어감", value: "기존 기간 안에 완전히 들어가는 기간", applies: true },
    { label: "바로 이어짐", value: "기존 기간이 끝난 바로 다음부터 시작하는 기간", applies: false },
  ] };
}

/** "매년 12월 31일에 소멸한다", "매월 25일에 지급한다" */
function yearly(text: string): Situations | undefined {
  const m = text.match(/(매년\s*(\d{1,2})월\s*(\d{1,2})일|(?:매월|매달)\s*(\d{1,2})일|(?:매월|매달)\s*(?:말일|마지막 ?날))(?!\s*씩)에?\s[^.]*(소멸|초기화|갱신|지급|발송|정산|결제|청구|마감|적립|삭제|부여|발생|등록|이체|출금)/);
  if (!m) return undefined;
  const [, when, mo, d, monthly] = m;
  const verb = m[5];
  const shown = (days: number) => { const x = new Date(Date.UTC(2025, Number(mo) - 1, Number(d) + days)); return `${x.getUTCMonth() + 1}월 ${x.getUTCDate()}일`; };
  const [before, on, after] = mo ? [shown(-1), shown(0), shown(1)] : [`${when.replace(/^매[월달]\s*/, "")} 전날`, when.replace(/^매[월달]\s*/, ""), `${when.replace(/^매[월달]\s*/, "")} 다음 날`];
  const points: Situation[] = [
    { label: `${when} 전날`, value: before, applies: false, expected: `아직 ${verb}되지 않는다` },
    { label: `${when} 당일`, value: on, applies: true, expected: `${josa(verb, "이", "가")} 한 번만 일어난다. 하루 중 몇 시인지도 기록한다` },
    { label: `${when} 다음 날`, value: after, applies: true, expected: `이미 ${verb}된 상태이고 다시 일어나지 않는다` },
  ];
  if (/말일|마지막/.test(when)) points.push({ label: "달마다 다른 말일", value: "2월 28일(평년), 2월 29일(윤년), 4월 30일, 5월 31일", applies: true, expected: `네 날짜 모두 그날 ${josa(verb, "이", "가")} 한 번씩 일어난다` });
  if (Number(monthly) > 28) points.push({ label: `${monthly}일이 없는 달`, value: "2월", applies: true, expected: `건너뛰지 않고 그달 마지막 날에 ${josa(verb, "이", "가")} 일어난다(정해지지 않았으면 PM 확인)` });
  return { axis: "경계값", note: when, points, ask: Number(monthly) > 28 ? `${monthly}일이 없는 달(예: 2월)에는` : undefined };
}

/** "휴무일인 매주 월요일에는 예약할 수 없다" */
function weekday(text: string): Situations | undefined {
  const day = text.match(/매주\s*([월화수목금토일])요일/)?.[1];
  if (!day) return undefined;
  const week = "월화수목금토일";
  const at = (d: number) => `${week[(week.indexOf(day) + d + 7) % 7]}요일`;
  return { axis: "경계값", note: `매주 ${day}요일`, points: [-1, 0, 1].map((d) => ({ label: at(d), value: at(d), applies: !d })) };
}

/** "예약금은 1인당 10,000원이다": 수량을 바꿔 곱셈을 확인 */
function perUnit(text: string): Situations | undefined {
  const m = text.match(/(\d+)\s*(인|명|개|건|장|박|매|통|부|kWh|kg|km|GB|MB|m|g|시간|분|일)(?:당|에)\s*(\d[\d,]*)\s*(원|점|포인트)/);
  if (!m || /(최대|최소|한도)/.test(text)) return undefined;
  const [n, unit, price] = [Number(m[1]), m[2], Number(m[3].replace(/,/g, ""))];
  return { axis: "정상", note: `수량별 계산 (${m[1]}${unit}당)`, points: [1, 3].map((k) => { const v = `${(n * k).toLocaleString("ko-KR")}${unit}`; return { label: v, value: v, applies: true, expected: `${(price * k).toLocaleString("ko-KR")}${m[4]}이다` }; }) };
}

/** "계좌번호를 보내면 "사기 주의" 경고를 노출한다": 그 상황이 아닐 때 나오지 않는지도 확인 */
function message(text: string): Situations | undefined {
  const cond = text.match(/^([^",]{4,50}?(?:하|되|이|으|르|기|치|보|오|가|내|지|나|리|키|우|읽|받|열)?면),?\s+"[^"]+"[^"]*(?:노출|표시|보여|보인|띄우|띄운|안내)/)?.[1];
  if (!cond || /(오류|실패|않|없|잘못|틀[리린렸]|만료|초과|비어|비우|중복|불가|미입력|누락|에러|예외|미달|잠[긴기]|거부|차단|부족|막)/.test(cond) || extractBounds(text).length) return undefined;
  return { axis: "정상", note: "문구가 나오는 상황과 나오지 않는 상황", points: [{ label: cond, value: `상황: ${cond}`, applies: true }, { label: "그 상황이 아닐 때", value: `"${cond}"에 해당하지 않는 상태`, applies: false }] };
}

/** "알림을 끈 채팅방은 푸시를 보내지 않는다": 켠 쪽은 그대로 동작하는지도 확인 */
function onOff(text: string): Situations | undefined {
  const m = text.match(/([가-힣]+[을를]) (끈|켠) ([가-힣]+)[은는이가에]/);
  if (!m || /"/.test(text) || extractBounds(text).length) return undefined;
  const at = (s: string) => `${m[1]} ${s} ${m[3]}`;
  const rule = text.replace(/\.$/, "");
  return { axis: "정상", note: `${m[1]} 켰을 때와 껐을 때`, points: [{ label: at(m[2]), value: at(m[2]), applies: true, expected: rule }, { label: at(m[2] === "끈" ? "켠" : "끈"), value: at(m[2] === "끈" ? "켠" : "끈"), applies: false, expected: "이 규칙이 적용되지 않는다. 설정을 바꾸면 앱을 다시 켜지 않아도 바로 반영된다" }] };
}

/** "이자는 원 단위 미만을 버린다", "10원 미만은 절사한다": 버림·반올림·올림이 갈리는 값 */
function rounding(text: string): Situations | undefined {
  const m = text.match(ROUNDING) ?? (/(원화|금액|요금|가격|원으로)/.test(text) ? text.match(/()소수점(?: ?(?:이하|아래))?[은는을를]?\s*(버린|버리|버림|절사|반올림|올림|올린)/) : null);
  if (!m) return undefined;
  const unit = Number((m[1] ?? "1").replace(/,/g, "")) || 1;
  const how = /반올림/.test(m[0]) ? "반올림" : /올림|올린/.test(m[0]) ? "올림" : "버림";
  const won = (v: number) => `${Number(v.toFixed(1)).toLocaleString("ko-KR")}원`;
  const base = 1234 * unit;
  return { axis: "경계값", note: `${unit.toLocaleString("ko-KR")}원 미만 ${how}`, points: [0, 0.4, 0.5, 0.9].map((r) => {
    const up = r > 0 && (how === "올림" || (how === "반올림" && r >= 0.5));
    const v = `계산 결과 ${won(base + r * unit)}`;
    return { label: `${how} (${won(base + r * unit)})`, value: v, applies: true, expected: `${won(base + (up ? unit : 0))}이 된다` };
  }) };
}

/** "만기일이 휴일이면 다음 영업일에 지급한다" */
function holiday(text: string): Situations | undefined {
  const m = text.match(/(?:휴일|공휴일|주말|휴무일|영업일이 아니)[가-힣]*면\s[^.]*?(다음|직전|이전|앞)\s*(영업일|평일)/);
  if (!m) return undefined;
  const later = m[1] === "다음";
  const day = (on: string, moved: string) => ({ label: on, value: on, applies: true, expected: moved });
  return { axis: "경계값", note: "평일, 주말, 연휴에 걸린 날", points: [
    day("평일인 날", "날짜가 옮겨지지 않고 그날 처리된다"),
    day("토요일인 날", later ? "다음 월요일에 처리된다(월요일도 휴일이면 그다음 영업일)" : "바로 앞 금요일에 처리된다(금요일도 휴일이면 그 앞 영업일)"),
    day("3일 연휴의 첫날", later ? "연휴가 끝난 뒤 첫 영업일에 한 번만 처리된다" : "연휴가 시작되기 전 마지막 영업일에 한 번만 처리된다"),
  ] };
}

/** "공휴일에는 요금에 30%를 더한다", "주말에는 요금을 20% 할인한다" */
function holidayRate(text: string): Situations | undefined {
  const m = text.match(/(공휴일|주말|휴일|명절)[^.\d]{0,6}에[는]?\s[^.]*?(?:요금|금액|가격|비용|수수료|이용료)[^.\d]*(\d+(?:\.\d+)?)\s*%[를을]?\s*(더|할증|가산|추가|할인|감면|인하)/);
  if (!m) return undefined;
  const off = /할인|감면|인하/.test(m[3]);
  const won = Math.round(10000 * (1 + ((off ? -1 : 1) * Number(m[2])) / 100)).toLocaleString("ko-KR");
  return { axis: "경계값", note: `${m[1]}과 아닌 날, 걸친 날`, points: [
    { label: "평일", value: "평일, 원래 요금 10,000원", applies: false, expected: "10,000원 그대로이다" },
    { label: m[1], value: `${m[1]}, 원래 요금 10,000원`, applies: true, expected: `${won}원이다` },
    { label: `${m[1]} 전날 밤부터 이어짐`, value: `${m[1]} 전날 23시부터 당일 1시까지`, applies: true, expected: `${m[1]}에 든 시간만 ${off ? "깎는지" : "더하는지"} 전체에 적용하는지 기록한다(정해지지 않았으면 PM 확인)` },
  ] };
}

/** "가입 기간은 6개월, 12개월, 24개월 중에서 선택한다": 선택지마다 확인 */
function choices(text: string): Situations | undefined {
  // "상태는 사용 가능, 충전 중, 고장 중 하나로 표시한다"
  const shown = text.match(/[은는을를]\s+([^.":]+?)\s*중\s*하나로\s*(?:표시|노출|보여|보인)/)?.[1]?.split(/\s*(?:[,，·/]|또는|혹은)\s*/).map((x) => x.trim()).filter(Boolean) ?? [];
  if (shown.length > 1 && shown.length <= 8 && shown.every((x) => x.length <= 15)) return { axis: "정상", note: `상태 ${shown.length}가지와 바뀌는 순간`, points: [
    ...shown.map((x) => ({ label: x, value: `실제 상태가 "${x}"인 대상`, applies: true, expected: `"${x}"${josa(x, "으로", "로").slice(x.length)} 표시된다` })),
    { label: "화면을 연 사이에 바뀜", value: `화면을 연 뒤 "${shown[0]}"에서 "${shown[1]}"${josa(shown[1], "으로", "로").slice(shown[1].length)} 바뀐 대상`, applies: true, expected: `"${shown[1]}"${josa(shown[1], "으로", "로").slice(shown[1].length)} 바뀌어 표시된다. 얼마 만에 바뀌는지도 기록한다` },
  ] };
  const list = text.match(/[은는을를]\s+([^.":]+?)\s*중(?:에서)?\s*(?:하나를?|한 가지를?|[가-힣]{1,8}[을를])?\s*(?:선택|고른|고를|지정)/)?.[1];
  const names = list?.split(/\s*(?:[,，·/]|또는|혹은)\s*/).map((x) => x.trim()).filter(Boolean) ?? [];
  names.forEach((x, i) => { names[i] = x.replace(/^매[월주년]\s+/, ""); });
  if (names.length < 2 || names.length > 8 || names.some((x) => x.length > 15)) return undefined;
  return { axis: "정상", note: `선택지 ${names.length}개와 목록에 없는 값`, points: [
    ...names.map((x) => ({ label: x, value: x, applies: true, expected: `"${x}"${josa(x, "이", "가").slice(x.length)} 선택되고 그대로 저장된다` })),
    { label: "목록에 없는 값", value: "목록에 없는 값, 선택하지 않은 상태", applies: false, expected: "고를 수 없거나 저장되지 않는다" },
  ] };
}

/** "경차는 요금을 50% 할인한다": 대상과 대상이 아닌 쪽 */
function groupRate(text: string): Situations | undefined {
  const m = text.match(/^([가-힣A-Za-z0-9 ]{1,14}?)[은는]\s(?:[가-힣]+\s)?[가-힣]*(?:요금|금액|가격|비용|이용료|수수료|배송비|주차비)[을를의]?\s*(\d+(?:\.\d+)?)\s*%[를을]?\s*(할인|감면|깎|할증|가산)/);
  if (!m || /(요금|금액|가격|비용|료|비|시간|기간)$/.test(m[1])) return undefined;
  const won = Math.round(10000 * (1 + ((/할증|가산/.test(m[3]) ? 1 : -1) * Number(m[2])) / 100)).toLocaleString("ko-KR");
  return { axis: "정상", note: `${m[1]}과 그 밖의 대상`, points: [
    { label: m[1], value: `${m[1]}, 원래 금액 10,000원`, applies: true, expected: `${won}원이다` },
    { label: `${m[1]} 아님`, value: `${m[1]}에 해당하지 않는 대상, 원래 금액 10,000원`, applies: false, expected: "10,000원 그대로이다" },
  ] };
}

/** "기본 금리는 연 3.0%이고 급여 이체 고객은 0.5%p 우대한다" */
function bonusRate(text: string): Situations | undefined {
  const m = text.match(/(\d+(?:\.\d+)?)\s*%(?!p|포인트)[^.\d]*?(?:이고|이며|[,，])\s*([가-힣A-Za-z ]+?)[은는에]게?는?\s*(?:연\s*)?(\d+(?:\.\d+)?)\s*%(?:p|포인트)[^.]*?(우대|가산|추가|더|감면|할인|인하)/);
  if (!m) return undefined;
  const [base, gap] = [Number(m[1]), Number(m[3])];
  const digits = Math.max(...[m[1], m[3]].map((x) => x.split(".")[1]?.length ?? 0));
  // 대출 금리의 '우대'는 내려가므로 방향을 정할 수 없으면 만들지 않는다
  if (/대출/.test(text) && /우대/.test(m[4])) return undefined;
  const total = base + (/감면|할인|인하/.test(m[4]) ? -gap : gap);
  return { axis: "정상", note: `${m[2].trim()}과 그 외`, points: [
    { label: `${m[2].trim()} 아님`, value: `${m[2].trim()}에 해당하지 않는 계정`, applies: false, expected: `${base.toFixed(digits)}%가 적용된다` },
    { label: m[2].trim(), value: m[2].trim(), applies: true, expected: `${total.toFixed(digits)}%가 적용된다` },
  ] };
}

/** "심사 중에는 신청을 취소할 수 없다": 그 전에는 되는지도 확인 */
function during(text: string): Situations | undefined {
  const state = text.match(/(?:^|\s)([가-힣]{2,8}) 중(?:에는|에|인 [가-힣]+[은는])\s[^.]*(?:수 없|불가|금지|받지 않|열지 않)/)?.[1];
  if (!state || /"/.test(text) || /^(이|그|선택|다음)$/.test(state)) return undefined;
  return { axis: "경계값", note: `${state} 전과 ${state} 중`, points: [
    { label: `${state} 직전`, value: `${josa(state, "이", "가")} 시작되기 직전 상태`, applies: false },
    { label: `${state} 중`, value: `${state} 중인 상태`, applies: true },
    { label: "화면을 연 사이에 상태가 바뀜", value: `화면을 연 뒤 ${josa(state, "이", "가")} 시작된 상태`, applies: true },
  ] };
}

/** "앱을 강제로 종료해도 장바구니가 유지된다" */
function killed(text: string, platform?: string): Situations | undefined {
  const m = text.match(/^(앱|브라우저|창|탭)[을를]\s*(?:강제로 |완전히 )?(?:종료해|닫아|꺼|껐다 켜)도\s([^".]*(?:유지|남아|이어|그대로)[^".]*)/);
  if (!m) return undefined;
  const app = m[1] === "앱" && platform !== "Web";
  const what = m[1] === "앱" ? "브라우저 탭" : m[1];
  return { axis: "정상", note: "닫았다 다시 연 뒤", points: [
    { label: "닫고 바로 다시 열기", value: app ? "작업 목록에서 밀어 종료한 뒤 다시 연 상태" : `${josa(what, "을", "를")} 닫고 다시 연 상태`, applies: true, expected: m[2].trim() },
    { label: "오래 지난 뒤 다시 열기", value: app ? "종료하고 기기를 껐다 켠 뒤 연 상태" : "PC를 껐다 켠 뒤 다시 연 상태", applies: true, expected: `${m[2].trim()}. 얼마나 오래 유지되는지도 기록한다` },
  ] };
}

/** "와이파이가 끊겨도 비밀번호로 문을 열 수 있다": 그 상황에서 실제로 해 보고, 되돌아온 뒤도 본다 */
function despite(text: string): Situations | undefined {
  const m = text.match(/^([^".,]{1,30}?[이가] (?:끊겨|끊어져|꺼져|없어|방전되어|방전돼|정전되어|종료되어|죽어|되어|돼))도\s([^".]*(?:수 있|된다|유지|동작|작동|계속)[^".]*)/);
  if (!m || /(저장|전송|동기화|이어)/.test(m[2])) return undefined;
  const state = m[1].replace(/겨$/, "긴").replace(/져$/, "진").replace(/어$/, "은").replace(/(되은|돼)$/, "된").replace(/없은$/, "없는").replace(/죽은$/, "죽은");
  return { axis: "정상", note: `${state} 상태와 되돌아온 뒤`, points: [
    { label: `${state} 상태`, value: `${state} 상태`, applies: true, expected: m[2].trim() },
    { label: "도중에 상황이 바뀜", value: `동작하는 도중에 ${state} 상태`, applies: true, expected: "멈추거나 중간 상태로 남지 않고 끝까지 처리된다" },
    { label: "되돌아온 뒤", value: `${state} 상태에서 5번 쓰고 원래대로 돌린 상태`, applies: true, expected: "그동안 한 동작이 기록에서 빠지거나 두 번 반영되지 않는다" },
  ] };
}

export const MASKED = /(가려|가린|마스킹|별표|\*)/;
/** "주민등록번호 뒷자리는 가려서 표시한다": 화면에서만 가려지고 다른 길로 새는지 확인 */
function masked(text: string): Situations | undefined {
  if (!MASKED.test(text) || !/(번호|이름|성명|연락처|이메일|주소|생년월일|개인정보)/.test(text) || /"/.test(text)) return undefined;
  const hidden = "가려진 값만 나온다";
  return { axis: "정상", note: "화면, 내보낸 파일, 서버 응답에서 모두 가려지는지", points: [
    { label: "화면 표시", value: "목록·상세·확인 화면", applies: true, expected: `정해진 자리가 ${hidden}` },
    { label: "복사·인쇄·내려받기", value: "복사한 글, 인쇄물, 내려받은 파일", applies: true, expected: `화면과 똑같이 ${hidden}` },
    { label: "서버 응답", value: "개발자 도구나 프록시로 본 응답", applies: true, expected: `화면에 보이지 않는 원래 값이 응답에도 없고 ${hidden}` },
  ] };
}

/** "반차는 0.5일, 반반차는 0.25일을 차감한다": 항목마다 따로 확인 */
function items(text: string): Situations | undefined {
  if (/확률/.test(text)) return undefined;
  const found = [...text.matchAll(/([가-힣A-Za-z]+?)[은는]?\s+(\d[\d,.]*\s*[천만억]?\s*(?:원|일|시간|분|점|포인트|개|회|장|배|%|퍼센트))(?=\s*(?:[,，]|이고|이며|[을를]|\s|$))/g)];
  const last = found.at(-1);
  if (found.length < 2 || !last) return undefined;
  // 값 사이에 다른 말이 없이 나열된 것만
  if (found.some((m, i) => i && !/^\s*(?:[,，]|이고,?|이며,?|그리고)\s*$/.test(text.slice(found[i - 1].index + found[i - 1][0].length, m.index)))) return undefined;
  const tail = text.slice(last.index + last[0].length).replace(/\.$/, "");
  if (!/(차감|적립|부과|지급|할인|제공|부여|공제|가산|환불|이다|입니다)/.test(tail)) return undefined;
  return { axis: "정상", note: `항목별 확인 (${found.map((m) => m[1]).join(", ")})`, points: found.map((m) => ({ label: m[1], value: m[1], applies: true, expected: `${m[2]}${tail}` })) };
}
