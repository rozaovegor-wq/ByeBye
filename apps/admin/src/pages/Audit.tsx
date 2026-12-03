import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { dateTime } from '../format';
import { ErrorBox, Loading, PageHead } from '../ui';

interface Entry {
  id: string;
  actorKind: string;
  actorId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  details: unknown;
  at: string;
}

const actions: Record<string, string> = {
  'admin.login': 'Вход в админку',
  'admin.2fa_enable': 'Включена двухфакторная проверка',
  'admin.create': 'Добавлен сотрудник',
  'operator.submit': 'Оператор отправил документы',
  'operator.approve': 'Оператор одобрен',
  'operator.reject': 'Оператор отклонён',
  'operator.reset_decision': 'Решение по оператору отменено',
  'operator.suspend': 'Оператор приостановлен',
  'document.approve': 'Документ принят',
  'document.reject': 'Документ не принят',
  'tour.submit': 'Тур отправлен на модерацию',
  'tour.publish': 'Тур опубликован',
  'tour.request_changes': 'Тур возвращён на доработку',
  'tour.withdraw': 'Тур снят с продажи',
  'order.confirm': 'Бронь подтверждена',
  'order.cancel_by_operator': 'Оператор отменил бронь',
  'payment.refund': 'Возврат покупателю',
  'payout.hold': 'Выплата удержана',
  'payout.release': 'Выплата отправлена',
  'dispute.close': 'Спор закрыт',
  'file.view': 'Просмотр файла сотрудником',
  'chat.view': 'Просмотр переписки сотрудником',
  'support.reply': 'Ответ поддержки',
  'user.block': 'Пользователь заблокирован',
  'user.unblock': 'Пользователь разблокирован',
  'user.delete': 'Пользователь удалил аккаунт',
  'review.hide': 'Отзыв скрыт',
  'review.show': 'Отзыв возвращён',
  'settings.update': 'Изменены настройки',
};
const actors: Record<string, string> = { admin: 'Сотрудник', user: 'Пользователь', system: 'Система' };

/** Журнал всех действий сотрудников и важных действий пользователей (ТЗ, раздел 6). */
export function Audit() {
  const q = useQuery({ queryKey: ['audit'], queryFn: () => api.get<{ items: Entry[] }>('/audit-log') });
  return (
    <>
      <PageHead title="Журнал действий" sub="Последние 300 записей" />
      <div className="card flush">
        {q.isLoading ? (
          <Loading />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Когда</th>
                <th>Кто</th>
                <th>Действие</th>
                <th>Подробности</th>
              </tr>
            </thead>
            <tbody>
              {q.data?.items.map((e) => (
                <tr key={e.id}>
                  <td className="muted" style={{ whiteSpace: 'nowrap' }}>{dateTime(e.at)}</td>
                  <td>{actors[e.actorKind] ?? e.actorKind}<div className="muted small">{e.actorId?.slice(0, 8)}</div></td>
                  <td>{actions[e.action] ?? e.action}</td>
                  <td className="muted small">{e.details ? JSON.stringify(e.details) : e.targetType ? `${e.targetType} ${e.targetId?.slice(0, 8)}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <ErrorBox error={q.error} />
    </>
  );
}
