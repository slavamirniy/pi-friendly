# Архитектура системы очереди сообщений

## 📊 Структура компонентов

```
┌─────────────────────────────────────────────────────────────┐
│                         App Page                             │
│  ┌───────────────────────────────────────────────────────┐  │
│  │                   AppProvider                          │  │
│  │  (Context: state, catalog, actions)                    │  │
│  └───────────────────────────────────────────────────────┘  │
│                            │                                 │
│         ┌──────────────────┴──────────────────┐             │
│         ▼                                      ▼             │
│  ┌─────────────┐                      ┌──────────────┐      │
│  │   Sidebar   │                      │  Main Area   │      │
│  │             │                      │              │      │
│  │ - Projects  │                      │   Chat       │      │
│  │ - Settings  │                      │   Component  │      │
│  │ - Theme     │                      │              │      │
│  └─────────────┘                      └──────────────┘      │
│                                              │               │
│                          ┌───────────────────┼───────────┐   │
│                          ▼                   ▼           ▼   │
│                   ┌────────────┐    ┌──────────┐  ┌────────┐│
│                   │  Messages  │    │ Composer │  │ Queue  ││
│                   │   List     │    │          │  │ Panel  ││
│                   └────────────┘    └──────────┘  └────────┘│
└─────────────────────────────────────────────────────────────┘
```

## 🔄 Поток данных для очереди

```
User Input
    │
    ├─── [Enter] ────────────────────┐
    │                                 ▼
    │                          Direct Submit
    │                          api('prompt')
    │                                 │
    │                                 ▼
    │                          Server Processing
    │
    └─── [Ctrl+Enter] ───────────────┐
                                      ▼
                              messageQueue.add()
                                      │
                                      ▼
                            Queue State Update
                                      │
                                      ▼
                          Subscribers notified
                                      │
                      ┌───────────────┴───────────────┐
                      ▼                               ▼
              MessageQueue Panel              Chat Component
              shows updated list              detects !busy
                                                      │
                                                      ▼
                                          processQueue() called
                                                      │
                                    ┌─────────────────┴─────────────┐
                                    ▼                               ▼
                            For each message:                  Update UI
                            - Set 'sending'                    - Show progress
                            - api('prompt')                    - Show status
                            - Wait for response
                            - Remove from queue
                            - 500ms delay
                                    │
                                    ▼
                            Next message or Done
```

## 🏗️ Структура MessageQueue класса

```typescript
MessageQueue
│
├── Properties
│   ├── queue: QueuedMessage[]          // Массив сообщений
│   ├── processing: boolean             // Флаг обработки
│   └── listeners: Function[]           // Подписчики на изменения
│
├── Public Methods
│   ├── add(text)                       // Добавить в очередь
│   ├── remove(id)                      // Удалить из очереди
│   ├── clear()                         // Очистить очередь
│   ├── getQueue()                      // Получить копию очереди
│   ├── subscribe(listener)             // Подписаться на изменения
│   └── processQueue(sendFn, onComplete)// Обработать очередь
│
└── Private Methods
    └── notify()                        // Уведомить подписчиков
```

## 🎯 Состояния сообщения в очереди

```
┌──────────┐
│ PENDING  │ ← Начальное состояние
└────┬─────┘
     │
     ▼
┌──────────┐
│ SENDING  │ ← Отправляется на сервер
└────┬─────┘
     │
     ├─── Success ───→ ┌──────┐
     │                 │ SENT │ → Remove from queue
     │                 └──────┘
     │
     └─── Error ────→ ┌───────┐
                      │ ERROR │ → Stay in queue
                      └───────┘
```

## 🔗 Связь между компонентами

```
┌────────────────────────────────────────────────────────┐
│                    Global Singleton                     │
│                  messageQueue instance                  │
└───────────────┬────────────────────┬───────────────────┘
                │                    │
    ┌───────────┴──────────┐    ┌────┴────────────┐
    ▼                      ▼    ▼                 ▼
Chat.tsx           Composer.tsx   MessageQueue.tsx
    │                      │                      │
    ├─ Subscribe          ├─ Add to queue        ├─ Subscribe
    ├─ Auto-process       ├─ Direct send         ├─ Display list
    └─ Handle busy        └─ Handle submit       └─ Remove items
```

## 📦 Файловая структура

```
pi-friendly-web/
│
├── app/
│   ├── lib/
│   │   ├── message-queue.ts          ← MessageQueue класс
│   │   ├── api.ts                    ← API функции
│   │   ├── AppContext.tsx            ← Глобальное состояние
│   │   └── version-manager.ts        ← Версионирование
│   │
│   ├── components/
│   │   ├── Chat.tsx                  ← Основной чат (+ очередь)
│   │   ├── Composer.tsx              ← Ввод (+ кнопка очереди)
│   │   ├── MessageQueue.tsx          ← NEW: Панель очереди
│   │   ├── MessageBubble.tsx         ← Улучшен дизайн
│   │   └── layout/
│   │       └── Sidebar.tsx           ← Улучшен дизайн
│   │
│   ├── types/
│   │   └── index.ts                  ← Типы (+ QueuedMessage)
│   │
│   ├── globals.css                   ← Стили (+ анимации)
│   └── page.tsx                      ← Главная (+ topbar)
│
└── IMPROVEMENTS.md                    ← Документация
```

## 🎨 CSS классы и анимации

```css
/* Новые анимации */
@keyframes slideInUp {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes pulse { ... }      /* Для индикаторов */
@keyframes typing { ... }     /* Для точек печати */

/* Используются в: */
.animate-slide-in           → Появление элементов
.animate-pulse-slow         → Индикатор очереди
.animate-bounce            → Точки при печати
```

## 🔄 Жизненный цикл сообщения

```
1. User types message
        ↓
2. User presses Ctrl+Enter
        ↓
3. Composer.onAddToQueue(text)
        ↓
4. messageQueue.add(text)
        ↓
5. New QueuedMessage created
        ↓
6. All subscribers notified
        ↓
7. MessageQueue panel updates
        ↓
8. Chat component detects queue
        ↓
9. Chat checks: !state.busy
        ↓
10. processQueue() starts
        ↓
11. Message status → 'sending'
        ↓
12. api('prompt', { chat, text })
        ↓
13. Wait for response
        ↓
14. Message status → 'sent'
        ↓
15. Remove from queue
        ↓
16. Wait 500ms
        ↓
17. Next message (if any)
```

## 💡 Ключевые особенности реализации

### 1. Singleton Pattern
```typescript
// Один экземпляр на все приложение
export const messageQueue = new MessageQueue();
```

### 2. Pub/Sub Pattern
```typescript
// Компоненты подписываются на изменения
useEffect(() => {
  const unsubscribe = messageQueue.subscribe(setQueue);
  return unsubscribe;
}, []);
```

### 3. Reactive Updates
```typescript
// Автоматическое обновление UI при изменении очереди
private notify() {
  this.listeners.forEach(listener => listener([...this.queue]));
}
```

### 4. Error Handling
```typescript
// Ошибки не останавливают приложение
try {
  await sendFunction(message.text);
} catch (error) {
  message.status = 'error';
  message.error = error.message;
  break; // Прерываем обработку
}
```

---

## 📈 Метрики производительности

- **Задержка между сообщениями:** 500ms
- **Максимальная высота панели:** 96 (384px)
- **Z-index панели:** 20
- **Анимации:** < 300ms каждая
- **Размер очереди:** Unlimited (пока)

---

## 🔮 Будущие оптимизации

1. **LocalStorage persistence**
   ```typescript
   // Сохранять очередь при перезагрузке
   localStorage.setItem('queue', JSON.stringify(queue));
   ```

2. **Priority queue**
   ```typescript
   // Приоритезация сообщений
   add(text: string, priority: number)
   ```

3. **Batch processing**
   ```typescript
   // Группировка похожих запросов
   processBatch(messages: QueuedMessage[])
   ```

4. **Rate limiting**
   ```typescript
   // Ограничение частоты отправки
   private rateLimit = new RateLimiter(10, '1m');
   ```

---

Эта архитектура обеспечивает:
- ✅ Модульность
- ✅ Расширяемость
- ✅ Тестируемость
- ✅ Производительность
- ✅ Поддерживаемость
