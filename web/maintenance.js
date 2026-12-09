import { banner, button, choices, choose, el, field, heading, listing, selected, withButton } from './widgets.js';

const roomName = (context, id) => context.rooms.find(room => room.id === id)?.label ?? id;
const providerName = (context, id) => context.providers.find(provider => provider.id === id)?.label ?? id;

function closeStop(context, stop, output) {
  const note = el('input', { 'aria-label': '恢复说明 ' + stop.id, maxlength: 160, placeholder: '恢复说明' });
  let token = crypto.randomUUID();
  note.addEventListener('input', () => { token = crypto.randomUUID(); });
  const close = button('恢复 ' + stop.id, () => withButton(close, async () => {
    await context.api.reopen(stop.id, note.value, token);
    if (!context.active()) return;
    context.changed();
    await show(context, '洗衣间已恢复。受影响预约仍可办理改约。');
  }, output));
  return el('div', { class: 'actions' }, note, close);
}

function history(context, stops, output) {
  if (!stops.length) return banner('当前没有停机单');
  return listing(['停机单', '设施及时间', '原因', '影响', '操作'], stops.map(stop => [
    stop.id,
    [roomName(context, stop.room), stop.day, stop.starts.join('、')].join(' · '),
    stop.ended ? stop.reason + ' · 已恢复：' + stop.resolution : stop.reason,
    stop.affected.length + ' 张票',
    stop.ended ? '已结束' : closeStop(context, stop, output),
  ]));
}

function handoverPanel(context, inventory, output) {
  const provider = choose('接手服务商', context.providers, context.providers[1].id);
  const slot = choose('交接生效时段', inventory.rooms[0].slots.map(item => ({ id: item.start, label: item.start })));
  const note = el('input', { id: 'handover-note', maxlength: 160, placeholder: '例如周中服务商交接' });
  let token = crypto.randomUUID();
  for (const element of [note, provider, slot]) {
    element.addEventListener('input', () => { token = crypto.randomUUID(); });
  }
  const submit = button('登记服务商交接', () => withButton(submit, async () => {
    const result = await context.api.handover({
      provider: provider.value, day: context.day, fromSlot: slot.value, reason: note.value,
    }, token);
    if (!context.active()) return;
    context.changed();
    await show(context, '已登记 ' + result.handover.id + '，由 ' + providerName(context, result.handover.provider) + ' 接手');
  }, output), 'primary');
  return el('div', { class: 'fields' },
    field('接手服务商', provider), field('交接生效时段', slot), field('交接事由', note), submit);
}

function handoverHistory(context, changes) {
  if (!changes.length) return banner('当前没有服务商交接记录');
  return listing(['交接单', '生效时点', '接手服务商', '事由'], changes.map(change => [
    change.id,
    change.day + ' ' + change.fromSlot,
    providerName(context, change.provider),
    change.reason,
  ]));
}

async function show(context, feedback = '') {
  const [stops, changes, inventory] = await Promise.all([
    context.api.maintenance(), context.api.handovers(), context.api.slots(),
  ]);
  if (!context.active()) return;
  const room = choose('停机设施', context.rooms);
  const times = el('fieldset', null);
  const note = el('input', { id: 'maintenance-note', maxlength: 160, placeholder: '例如因检修暂停' });
  const output = el('div', { 'aria-live': 'polite' }, feedback ? banner(feedback) : null);
  let token = crypto.randomUUID();

  function refreshChoices() {
    const info = inventory.rooms.find(info => info.id === room.value);
    const offered = info.slots.filter(slot => !slot.expired && !slot.stopped).map(slot => ({
      id: slot.start, label: slot.start + '（' + providerName(context, slot.provider) + '）',
    }));
    choices(times, 'stopped-slot', offered);
    if (!offered.length) times.append(banner('本设施当天没有可新增的停机时段'));
    submit.disabled = offered.length === 0;
  }

  const submit = button('发布停机', () => withButton(submit, async () => {
    const result = await context.api.stop({
      room: room.value, day: context.day, starts: selected(times), reason: note.value,
    }, token);
    if (!context.active()) return;
    context.changed();
    await show(context, '已发布 ' + result.stop.id + '，影响 ' + result.stop.affected.length + ' 张预约票');
  }, output), 'primary');

  room.addEventListener('change', refreshChoices);
  for (const element of [note, room, times]) {
    element.addEventListener('input', () => { token = crypto.randomUUID(); });
  }
  refreshChoices();
  context.panel.replaceChildren(
    heading('洗衣间运营', context.day + ' · 演示操作入口'),
    button('查看本日交班', () => context.go('shift')),
    el('h2', null, '服务商交接'),
    banner('交接前已成立的票面继续有效，学生无需重新预约；交班按各家承诺的票分别核对。'),
    handoverPanel(context, inventory, output),
    handoverHistory(context, changes),
    el('h2', null, '停机登记'),
    el('div', { class: 'fields' }, field('停机设施', room), field('停机事由', note)),
    el('h2', null, '受影响时段'), times, submit, output,
    el('h2', null, '停机记录'), history(context, stops, output),
  );
}

export async function mount(context) {
  await show(context);
}
