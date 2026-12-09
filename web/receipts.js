import { banner, button, choose, el, field, heading, listing, withButton } from './widgets.js';

const states = { booked: '预约有效', displaced: '待重新安置', cancelled: '已取消' };
const eventLabels = { book: '预约', stop: '停机影响', move: '重新安置', cancel: '取消' };
const roomName = (context, id) => context.rooms.find(room => room.id === id)?.label ?? id;
const providerName = (context, id) => context.providers.find(provider => provider.id === id)?.label ?? id;
const position = (context, item) => roomName(context, item.room) + ' · ' + item.day + ' ' + item.start;
const faceOf = (context, item) => position(context, item) + ' · ' + providerName(context, item.provider);

function historyPanel(context, ticket) {
  return listing(['票面', '操作', '时段与服务商', '说明'], ticket.history.map(event => [
    'v' + event.revision,
    eventLabels[event.type],
    event.from ? faceOf(context, event.from) + ' → ' + faceOf(context, event.to)
      : faceOf(context, event.at),
    event.reason ?? '–',
  ]));
}

function cancelPanel(context, item, output) {
  const token = crypto.randomUUID();
  const toggle = button('取消预约', () => {
    const leave = button('保留预约', () => {
      confirmation.hidden = true;
      toggle.disabled = false;
      toggle.focus();
    });
    const confirm = button('确认取消', () => withButton(confirm, async () => {
      try {
        await context.api.cancel(item.id, item.revision, token);
        if (!context.active()) return;
        context.changed();
        await showTicket(context, item.id, '预约已取消');
      } catch (error) {
        if (error.code !== 'stale-ticket') throw error;
        if (context.active()) await showTicket(context, item.id, error.message);
      }
    }, output));
    confirmation.replaceChildren(banner('取消后该服务日可重新预约。'), leave, confirm);
    confirmation.hidden = false;
    toggle.disabled = true;
    leave.focus();
  });
  const confirmation = el('div', { class: 'actions', hidden: true });
  return el('div', { class: 'cancel-area' }, toggle, confirmation);
}

function movePanel(context, item, options, output) {
  if (!options.length) return banner('同一服务日暂时没有可改约的时段。');
  const optionsForUser = options.map((option, index) => ({
    id: String(index),
    label: faceOf(context, option) + ' · 余 ' + option.free + ' 台',
  }));
  const select = choose('替代时段', optionsForUser);
  const guidance = banner('');
  const refresh = () => {
    const option = options[Number(select.value)];
    guidance.textContent = option.provider === item.provider
      ? '改约后仍由 ' + providerName(context, item.provider) + ' 兑付。'
      : '改约后取件安排改为 ' + faceOf(context, option) + '，由 ' +
        providerName(context, option.provider) + ' 承接；原票保留在办理记录中。';
  };
  let token = crypto.randomUUID();
  select.addEventListener('change', () => { token = crypto.randomUUID(); refresh(); });
  refresh();
  const save = button('确认改约', () => withButton(save, async () => {
    const selected = options[Number(select.value)];
    const { room, day, start } = selected;
    try {
      await context.api.move(item.id, item.revision, { room, day, start }, token);
      if (!context.active()) return;
      context.changed();
      await showTicket(context, item.id, '改约成功，新确认已注明取件安排：' + faceOf(context, selected));
    } catch (error) {
      if (!['stale-ticket', 'full', 'past', 'stopped'].includes(error.code)) throw error;
      if (context.active()) await showTicket(context, item.id, error.message);
    }
  }, output), 'primary');
  return el('div', { class: 'actions' }, field('替代时段', select), guidance, save);
}

async function showTicket(context, id, info = '') {
  const { ticket, alternatives } = await context.api.ticket(id);
  if (!context.active()) return;
  const result = el('div', { 'aria-live': 'polite' }, info ? banner(info) : null);
  const tools = el('div', { class: 'actions' });
  if (ticket.status === 'displaced') tools.append(movePanel(context, ticket, alternatives, result));
  if (ticket.status !== 'cancelled') tools.append(cancelPanel(context, ticket, result));
  context.panel.replaceChildren(
    heading('预约票 ' + ticket.id, faceOf(context, ticket)),
    banner(states[ticket.status] + ' · v' + ticket.revision + ' · 承诺服务商 ' + providerName(context, ticket.provider)),
    button('返回预约票列表', () => context.go('tickets')),
    tools, result, el('h2', null, '办理记录'), historyPanel(context, ticket),
  );
}

async function showList(context) {
  const tickets = await context.api.tickets();
  if (!context.active()) return;
  const rows = tickets.map(ticket => [
    ticket.id,
    faceOf(context, ticket),
    states[ticket.status],
    button('查看 ' + ticket.id, () => context.go('tickets', { ticket: ticket.id })),
  ]);
  context.panel.replaceChildren(
    heading('我的预约票', '按办理时间查看，服务商交接不影响已成立的票面。'),
    rows.length ? listing(['票号', '时段与服务商', '状态', '操作'], rows) : banner('还没有预约票'),
  );
}

export async function mount(context) {
  if (context.args.ticket) return showTicket(context, context.args.ticket);
  return showList(context);
}
