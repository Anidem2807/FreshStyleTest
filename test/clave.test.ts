import { describe, expect, it, vi } from 'vitest';
import { cambiarClave } from '../src/web/clave';

const CAPTCHA = 'captcha';
function falso(op: { entrar?: any[]; cambiar?: any; otras?: any } = {}) {
  const entrar = [...(op.entrar ?? [null])];
  const auth = {
    getUser: vi.fn(async () => ({ data: { user: { email: 'nuevo@somosstyle.com' } }, error: null })),
    signInWithPassword: vi.fn(async (_: any) => ({ error: entrar.shift() ?? null })),
    updateUser: vi.fn(async (_: any) => ({ error: op.cambiar ?? null })),
    signOut: vi.fn(async (_: any) => ({ error: op.otras ?? null })),
  };
  return { auth, sb: { auth } as any };
}
const token = async () => 'tk';

describe('cambiar mi contraseña', () => {
  it('comprueba la actual, pone la nueva y cierra las demás sesiones, no esta', async () => {
    const { auth, sb } = falso();
    expect(await cambiarClave(sb, 'anterior1', 'nuevaclave1', token, CAPTCHA)).toEqual({ otrasCerradas: true });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'nuevo@somosstyle.com', password: 'anterior1', options: { captchaToken: 'tk' } });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'nuevaclave1', current_password: 'anterior1' });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'others' });
  });
  it('con la actual equivocada no cambia nada', async () => {
    const { auth, sb } = falso({ entrar: [{ code: 'invalid_credentials' }] });
    await expect(cambiarClave(sb, 'equivocada', 'nuevaclave1', token, CAPTCHA)).rejects.toMatchObject({ campo: 'actual' });
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it('rechaza una corta o igual sin llamar a Supabase', async () => {
    const { auth, sb } = falso();
    await expect(cambiarClave(sb, 'anterior1', 'corta', token, CAPTCHA)).rejects.toMatchObject({ campo: 'nueva' });
    await expect(cambiarClave(sb, 'anterior1', 'anterior1', token, CAPTCHA)).rejects.toMatchObject({ campo: 'nueva' });
    expect(auth.getUser).not.toHaveBeenCalled();
  });
  it('si el captcha venció pide otro una sola vez', async () => {
    const c = { code: 'captcha_failed' };
    const bien = falso({ entrar: [c, null] });
    await cambiarClave(bien.sb, 'anterior1', 'nuevaclave1', token, CAPTCHA);
    expect(bien.auth.signInWithPassword).toHaveBeenCalledTimes(2);
    const mal = falso({ entrar: [c, c] });
    await expect(cambiarClave(mal.sb, 'anterior1', 'nuevaclave1', token, CAPTCHA)).rejects.toThrow(CAPTCHA);
    expect(mal.auth.updateUser).not.toHaveBeenCalled();
  });
  it('una contraseña débil se explica y no cierra sesiones', async () => {
    const { auth, sb } = falso({ cambiar: { code: 'weak_password' } });
    await expect(cambiarClave(sb, 'anterior1', 'nuevaclave1', token, CAPTCHA)).rejects.toMatchObject({ campo: 'nueva' });
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it('si no se pudieron cerrar las demás sesiones, el cambio igual cuenta', async () => {
    const { sb } = falso({ otras: { message: 'x' } });
    expect(await cambiarClave(sb, 'anterior1', 'nuevaclave1', token, CAPTCHA)).toEqual({ otrasCerradas: false });
  });
});
