/**
 * State composite trend + Form Non-submission defaulters stay hidden
 * until after 31 Mar 2027 (visible from 1 Apr 2027 local calendar day).
 */
const UNLOCK_AFTER_YMD = 20270331; // exclusive: visible when today > this date

function toYmd(date) {
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

export function isOverviewDeferredPanelsVisible(now = new Date()) {
  return toYmd(now) > UNLOCK_AFTER_YMD;
}
