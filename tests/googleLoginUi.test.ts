// Google でログインのボタン(画面側)。実際のサインインは、本番の生成元でしか動かないので、ここでは条件だけを確かめる
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GOOGLE_CLIENT_ID, isLineBrowser, listenGoogleCredential, receiveGoogleCredential } from '../src/utils/googleIdentity';

const read = (p: string) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf-8');

describe('Google のボタン', () => {
  it('LINE のアプリ内ブラウザでは出さない', () => {
    expect(isLineBrowser('Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 Safari Line/15.1.0')).toBe(true);
    expect(isLineBrowser('Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1')).toBe(false);
    expect(read('src/components/GoogleSignInButton.tsx')).toContain('if (isLineBrowser(navigator.userAgent)) return;');
  });

  it('後から出たボタンが受け取り、閉じたら前のボタンに戻る', () => {
    const got: string[] = [];
    const first = listenGoogleCredential((c) => got.push('first:' + c));
    const second = listenGoogleCredential((c) => got.push('second:' + c));
    receiveGoogleCredential('a');
    second();
    receiveGoogleCredential('b');
    first();
    receiveGoogleCredential('c');
    expect(got).toEqual(['second:a', 'first:b']);
  });

  it('パスワードでの結び付けの画面は無い。古いサーバーが求めてきたら、使えないときの文を出す', () => {
    const modal = read('src/components/LoginModal.tsx');
    expect(modal).not.toContain('google-link-password');
    expect(modal).toContain("result.code !== 'google_link' ? result.message : GOOGLE_UNAVAILABLE");
  });

  it('クライアントIDは、サーバーと同じ', () => {
    expect(read('gas/Code.gs')).toContain(`const GOOGLE_CLIENT_ID = '${GOOGLE_CLIENT_ID}';`);
  });

  it('Google のスクリプトは、ボタンを出すときだけ読み込む(index.html には書かない)', () => {
    expect(read('index.html')).not.toContain('accounts.google.com');
    expect(read('src/utils/googleIdentity.ts')).toContain("'https://accounts.google.com/gsi/client'");
  });
});
