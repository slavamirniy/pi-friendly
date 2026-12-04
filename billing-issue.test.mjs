import test from 'node:test';
import assert from 'node:assert/strict';
import { isInsufficientFunds } from './web/billing-issue.js';

test('нехватка средств распознаётся в ответах роутера и провайдера', () => {
  // Роутер: код и текст про квоту.
  assert.equal(isInsufficientFunds('insufficient_quota'), true);
  assert.equal(isInsufficientFunds('{"error":{"code":"insufficient_quota"}}'), true);
  // Провайдер (реальный 403 из задачи): китайский текст и код.
  assert.equal(
    isInsufficientFunds(
      '{"type":"insufficient_user_quota","reason":"您的可用额度（账户余额或订阅额度）不足，平台无法完成本次预扣或调用。"}',
    ),
    true,
  );
  // Английские формулировки провайдеров.
  assert.equal(isInsufficientFunds('You exceeded your current quota, please check your plan and billing details.'), true);
  assert.equal(isInsufficientFunds('Insufficient credits for this request.'), true);
  // Русские подсказки самого приложения.
  assert.equal(isInsufficientFunds('Закончился лимит сервиса'), true);
  assert.equal(isInsufficientFunds('Недостаточно токенов на балансе'), true);
});

test('обычные ошибки не считаются нехваткой средств', () => {
  assert.equal(isInsufficientFunds(''), false);
  assert.equal(isInsufficientFunds(undefined), false);
  assert.equal(isInsufficientFunds('pi не ответил за 30 с.'), false);
  assert.equal(isInsufficientFunds('400 Bad Request: invalid model'), false);
  assert.equal(isInsufficientFunds('Контекст переполнился — сжимаю историю'), false);
});