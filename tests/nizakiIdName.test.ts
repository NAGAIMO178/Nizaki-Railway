// 会員サービスの正式名称は「NIZAKI ID」。アプリ(src)に「神埼ID」は残さない(GAS の文は、再デプロイが要るため別)。
// ログイン画面: 見出しはロゴ(白の版)+「ログイン」。お試しログインは、見出しとボタンだけ。
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : /\.(tsx?|jsx?)$/.test(e.name) ? [p] : [];
  });

describe('名称', () => {
  it('src のどのファイルにも「神埼ID」「神埼 ID」が無い(台帳の古い題名を、表示のときに置き換える pointTitle.ts だけは、置き換える元として持つ)', () => {
    const allowed = path.join('src', 'utils', 'pointTitle.ts');
    const hits = walk(path.join(root, 'src')).filter((f) => /神埼\s?ID/.test(fs.readFileSync(f, 'utf-8')));
    expect(hits.map((f) => path.relative(root, f)).filter((f) => f !== allowed)).toEqual([]);
    // pointTitle.ts の中では、置き換えの元(と、その説明)としてだけ
    const pt = fs.readFileSync(path.join(root, allowed), 'utf-8');
    expect(pt).toContain("['神埼ID 新規登録ウェルカムボーナス', 'NIZAKI ID 新規登録ウェルカムボーナス']");
  });
});

describe('ログイン画面', () => {
  const s = fs.readFileSync(path.join(root, 'src/components/LoginModal.tsx'), 'utf-8');
  it('見出し: 白のロゴ。黄色い札・「神埼鉄道 公式会員サービス」・電車のアイコンは無い。見出しの文字に「NIZAKI ID」を繰り返さない', () => {
    expect(s).toContain("import nizakiIdLogoWhite from '../assets/images/nizaki-id-logo-white.png';");
    expect(s).toContain('<img src={nizakiIdLogoWhite} alt="NIZAKI ID"');
    expect(s).not.toContain('公式会員サービス');
    expect(s).not.toContain('bg-amber-400 text-[#221C35]');
    expect(s).not.toMatch(/<Train\b/);
    expect(s).toContain(": 'ログイン'}");
    expect(s).toContain("? '新規会員登録（無料）'");
  });
  it('お試しログイン: 見出しは「お試しログイン」、ボタンは「お試し会員でログイン」。説明文・「パスワード不要」の札は無い', () => {
    expect(s).toContain('お試しログイン');
    expect(s).toContain('<span>お試し会員でログイン</span>');
    expect(s).not.toMatch(/>\s*パスワード不要\s*</); // 画面の札(中の説明のコメントは別)
    expect(s).not.toContain('として即座に認証し');
    expect(s).not.toContain('ワンタップ');
  });
  it('ロゴは、縮めて置いてある(元の 1024×1024 のままではない)。紫の版も置いてある', () => {
    for (const f of ['nizaki-id-logo-white.png', 'nizaki-id-logo-purple.png']) {
      const buf = fs.readFileSync(path.join(root, 'src/assets/images', f));
      const w = buf.readUInt32BE(16);
      const h = buf.readUInt32BE(20);
      expect(h, f).toBe(112);
      expect(w, f).toBeLessThan(200);
      expect(buf.length, f).toBeLessThan(30_000);
    }
  });
});
