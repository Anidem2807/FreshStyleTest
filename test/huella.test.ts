import { describe, expect, it } from 'vitest';
import { explicarFalla, nombreDispositivo } from '../src/web/huella';

describe('huella o Face ID', () => {
  it('cerrar la ventana del celular no se trata como error', () => {
    expect(explicarFalla({ name: 'NotAllowedError', code: 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY' }, 'entrar').cancelado).toBe(true);
    expect(explicarFalla({ name: 'NotAllowedError' }, 'activar').cancelado).toBe(true);
  });
  it('explica una huella quitada y un dispositivo repetido', () => {
    expect(explicarFalla({ code: 'webauthn_credential_not_found' }, 'entrar')).toMatchObject({ cancelado: false, mensaje: expect.stringContaining('ya no está activa') });
    expect(explicarFalla({ name: 'InvalidStateError', code: 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' }, 'activar').mensaje).toContain('ya tiene');
  });
  it('un error desconocido manda a la contraseña', () => {
    expect(explicarFalla({ message: 'boom' }, 'entrar').mensaje).toContain('contraseña');
  });
  it('reconoce el dispositivo', () => {
    expect(nombreDispositivo('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)')).toBe('iPhone');
    expect(nombreDispositivo('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('iPad');
    expect(nombreDispositivo('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('Mac');
    expect(nombreDispositivo('Mozilla/5.0 (Linux; Android 15) Mobile Safari')).toBe('Celular Android');
  });
});
