import { nameOf, t } from '../../../shared/i18n/t'
import { currentLanguage } from '../../../shared/i18n/language'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'

/*
 * The readiness checks arrive as English sentences (WorkOrderReadinessService), several with lists inside them, which the
 * flat templates of serverMessages.ko.json cannot turn around. Each sentence is matched here and put together again in
 * Korean; one that matches nothing shows as the server sent it.
 */

type Rule = [RegExp, (found: string[]) => string]

/** "EQ-1 has 16 h available in the planned window (2 h down)" without its subject. */
function available(text: string): string {
  const found = /^([\d.]+) h available in the planned window(?: \(([\d.]+) h down\))?$/.exec(text)
  if (!found) return text
  return found[2] === undefined ? t('{hours} h available in the planned window', { hours: found[1] })
    : t('{hours} h available in the planned window ({down} h down)', { hours: found[1], down: found[2] })
}

/** The same hours as a number alone, for a sentence that already names the planned window. */
function hoursOnly(text: string): string {
  const found = /^([\d.]+) h available in the planned window(?: \(([\d.]+) h down\))?$/.exec(text)
  if (!found) return text
  return found[2] === undefined ? t('{hours} h', { hours: found[1] }) : t('{hours} h ({down} h down)', { hours: found[1], down: found[2] })
}

/** How the needed hours come about: at an efficiency, with a changeover. */
function needed(hours: string, efficiency?: string, changeover?: string): string {
  const parts = [
    ...(efficiency === undefined ? [] : [t('at {percent}% efficiency', { percent: efficiency })]),
    ...(changeover === undefined ? [] : [t('with {hours} h changeover', { hours: changeover })]),
  ]
  const need = t('{hours} h', { hours })
  return parts.length === 0 ? need : `${need} (${parts.join(', ')})`
}

/** One person of the crew's line: "kim 16 h", "lee 50% of 8 h", "lee has no shifts set". */
function crewPart(part: string): string {
  let found = /^(.+) has no shifts set$/.exec(part)
  if (found) return t('{name} (no shifts)', { name: found[1] })
  found = /^(.+) does not work in the planned window$/.exec(part)
  if (found) return t('{name} (not working then)', { name: found[1] })
  found = /^(.+?)( of)? ([\d.]+) h$/.exec(part)
  if (!found) return part
  const hours = t('{hours} h', { hours: found[3] })
  return found[2] ? t('{name} of {hours}', { name: found[1], hours }) : `${found[1]} ${hours}`
}

/** "kim on WO-0007 for 3 h" or "kim on WO-0007". */
function booking(part: string): string {
  const found = /^(.+?) on (\S+)(?: for ([\d.]+) h)?$/.exec(part)
  if (!found) return part
  const where = t('{name} on {number}', { name: found[1], number: found[2] })
  return found[3] === undefined ? where : `${where} ${t('{hours} h', { hours: found[3] })}`
}

/** The short materials of a list, each "CODE (need 5 kg, available 1)", with any substitutes after it. */
function materials(list: string): string {
  return list
    .replace(/\(need ([\d.]+) ([^,()]*), available ([\d.]+)\)/g,
      (_, need: string, unit: string, free: string) => t('(need {need} {unit}, available {available})', { need, unit: nameOf('unit', unit), available: free }))
    .replace(/; substitutes in stock: /g, t('; substitutes in stock: '))
}

function substitutes(list: string): string {
  return t('Approved substitutes can cover {list}; put them in instead.', { list: materials(list).replace(/\) with /g, `) ${t('with substitutes')} `) })
}

const status = (value: string) => nameOf('workOrderStatus', value.replace(/_/g, ' '))

const RULES: Rule[] = [
  [/^Work order is ([a-z_]+)\.$/, (f) => t('The work order is: {status}.', { status: status(f[1]) })],
  [/^Work order is ([a-z_]+); it takes no more runs\.$/, (f) => t('The work order is: {status}. It takes no more runs.', { status: status(f[1]) })],
  [/^Approve the work order before starting a run\.$/, () => t('Approve the work order before starting a run.')],
  [/^Choose the workflow the order runs on\.$/, () => t('Choose the workflow the order runs on.')],
  [/^Runs start on workflow revision v(\d+)\.$/, (f) => t('Runs start on workflow revision v{version}.', { version: f[1] })],
  [/^The workflow has no published revision; publish one so runs are fixed to a version\.$/,
    () => t('The workflow has no published revision; publish one so runs are fixed to a version.')],
  [/^Runs will start without process steps: ([\s\S]+)$/, (f) => t('Runs will start without process steps: {reason}', { reason: translateServerMessage(f[1]) })],
  [/^No target item; what the runs produce is not checked\.$/, () => t('No target item; what the runs produce is not checked.')],
  [/^No target quantity; materials are not checked\.$/, () => t('No target quantity; materials are not checked.')],
  [/^The target quantity has already been produced\.$/, () => t('The target quantity has already been produced.')],
  [/^Still to produce: ([\d.]+)\.$/, (f) => t('Still to produce: {quantity}.', { quantity: f[1] })],
  [/^No BOM; materials are neither planned nor checked\.$/, () => t('No BOM; materials are neither planned nor checked.')],
  [/^The work order's BOM no longer exists\.$/, () => t("The work order's BOM no longer exists.")],
  [/^BOM (.+) v(\d+) is ([a-z_]+); approve it first\.$/,
    (f) => t('BOM {name} v{version} is {status}; approve it first.', { name: f[1], version: f[2], status: nameOf('bomStatus', f[3].replace(/_/g, ' ')) })],
  [/^BOM (.+) v(\d+) is approved\.$/, (f) => t('BOM {name} v{version} is approved.', { name: f[1], version: f[2] })],

  [/^Materials could not be calculated: ([\s\S]+)$/, (f) => t('Materials could not be calculated: {reason}', { reason: translateServerMessage(f[1]) })],
  [/^Short of ([\s\S]+?)\.(?: Approved substitutes cover ([\s\S]+); put them in instead\.)?$/,
    (f) => `${t('Short of {list}.', { list: materials(f[1]) })}${f[2] === undefined ? '' : ` ${substitutes(f[2])}`}`],
  [/^Approved substitutes cover ([\s\S]+); put them in instead\.$/, (f) => substitutes(f[1])],
  [/^Materials for ([\d.]+) are in stock\.$/, (f) => t('Materials for {quantity} are in stock.', { quantity: f[1] })],
  [/^(LOT [\s\S]+?)\. Use these first\.$/, (f) => {
    const list = f[1].split('; ').map((part) => {
      const lot = /^LOT (.+) of (.+) expires on (\S+)$/.exec(part)
      if (lot) return t('LOT {lot} of {item} expires on {date}', { lot: lot[1], item: lot[2], date: lot[3] })
      const more = /^and (\d+) more$/.exec(part)
      return more ? t('and {count} more', { count: more[1] }) : part
    }).join('; ')
    return t('{list}. Use these first.', { list })
  }],
  [/^Estimated material cost: ([\d.]+)( \(some materials have no unit cost, so they are left out\))?\.$/,
    (f) => f[2] === undefined ? t('Estimated material cost: {cost}.', { cost: f[1] })
      : t('Estimated material cost: {cost} (some materials have no unit cost, so they are left out).', { cost: f[1] })],

  [/^The assigned equipment no longer exists; assign other equipment\.$/, () => t('The assigned equipment no longer exists; assign other equipment.')],
  [/^Equipment (.+) is inactive; assign other equipment\.$/, (f) => t('Equipment {name} is inactive; assign other equipment.', { name: f[1] })],
  [/^Equipment (.+) is under maintenance\.$/, (f) => t('Equipment {name} is under maintenance.', { name: f[1] })],
  [/^Equipment (.+) is assigned; set the planned start and end to check its time\.$/,
    (f) => t('Equipment {name} is assigned; set the planned start and end to check its time.', { name: f[1] })],
  [/^The planned window is longer than 366 days, so Equipment (.+)'s time is not checked\.$/,
    (f) => t('The planned window is longer than 366 days, so the time of equipment {name} is not checked.', { name: f[1] })],
  [/^Equipment (.+?) has ([\d.]+ h available in the planned window(?: \([\d.]+ h down\))?); it has no capacity per hour, so the output is not checked\.$/,
    (f) => t('Equipment {name}: {available}. It has no capacity per hour, so the output is not checked.', { name: f[1], available: available(f[2]) })],
  [/^Equipment (.+?) has ([\d.]+ h available in the planned window(?: \([\d.]+ h down\))?)\.$/,
    (f) => t('Equipment {name}: {available}.', { name: f[1], available: available(f[2]) })],
  [/^Equipment (.+?) needs ([\d.]+) h(?: at ([\d.]+)% efficiency)?(?: \(with ([\d.]+) h changeover\))? for ([\d.]+) but has only ([\s\S]+)\.$/,
    (f) => t('Equipment {name} needs {needed} for {quantity}, but has only {available}.',
      { name: f[1], needed: needed(f[2], f[3], f[4]), quantity: f[5], available: currentLanguage() === 'ko' ? hoursOnly(f[6]) : available(f[6]) })],
  [/^Equipment (.+?) needs ([\d.]+) h(?: at ([\d.]+)% efficiency)?(?: \(with ([\d.]+) h changeover\))? of the ([\s\S]+)\.$/,
    (f) => t('Equipment {name} needs {needed}; {available}.', { name: f[1], needed: needed(f[2], f[3], f[4]), available: available(f[5]) })],
  [/^Follows (\S+) on Equipment (.+?): (\d+) min changeover from (.+) to (.+)\.$/,
    (f) => t('Follows {number} on equipment {name}: {minutes} min changeover from {from} to {to}.', { number: f[1], name: f[2], minutes: f[3], from: f[4], to: f[5] })],
  [/^Equipment (.+?)(?: runs at most (\d+) work orders at once and)? is also planned for (.+?)(?: and (\d+) more)? in this window\.$/, (f) => {
    const orders = f[4] === undefined ? f[3] : `${f[3]} ${t('and {count} more', { count: f[4] })}`
    return f[2] === undefined ? t('Equipment {name} is also planned for {orders} in this window.', { name: f[1], orders })
      : t('Equipment {name} runs at most {limit} work orders at once and is also planned for {orders} in this window.', { name: f[1], limit: f[2], orders })
  }],

  [/^The crew is named; set the planned start and end to check their time\.$/,
    () => t('The crew is named; set the planned start and end to check their time.')],
  [/^The planned window is longer than 366 days, so the crew's time is not checked\.$/,
    () => t("The planned window is longer than 366 days, so the crew's time is not checked.")],
  [/^Crew in the planned window: ([\s\S]+)\.$/, (f) => t('Crew in the planned window: {people}.', { people: f[1].split(', ').map(crewPart).join(', ') })],
  [/^Also booked at the same time: ([\s\S]+)\.$/, (f) => t('Also booked at the same time: {people}.', { people: f[1].split(', ').map(booking).join(', ') })],
]

/** A readiness check's message in the screens' language. */
export function checkText(message: string): string {
  if (currentLanguage() !== 'ko') return message
  for (const [pattern, korean] of RULES) {
    const found = pattern.exec(message)
    if (found) return korean(found)
  }
  return translateServerMessage(message)
}
