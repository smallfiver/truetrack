import { NextRequest, NextResponse } from 'next/server';
import { d1Query } from '@/lib/d1';
import { esquecerUsuario, findUserById, getSessionUser, hashPassword, verifyPassword } from '@/lib/session';

// GET — perfil do usuário logado
export async function GET(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const row = await findUserById(user.id);
  return NextResponse.json({
    user,
    profile: {
      id: row.id,
      email: row.email,
      name: row.name,
      company_name: row.company_name,
      plan: row.plan,
      created_at: row.created_at,
    },
  });
}

// PATCH — atualiza nome/empresa, ou troca a senha (current_password + new_password)
export async function PATCH(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { name, company_name, current_password, new_password } = await request.json();

  if (new_password !== undefined) {
    if (String(new_password).length < 8) {
      return NextResponse.json({ error: 'Senha deve ter pelo menos 8 caracteres.' }, { status: 400 });
    }
    const row = await findUserById(user.id);
    if (!verifyPassword(String(current_password || ''), row.password_hash)) {
      return NextResponse.json({ error: 'Senha atual incorreta.' }, { status: 400 });
    }
    await d1Query('UPDATE upfiy_users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
      hashPassword(String(new_password)),
      user.id,
    ]);
    esquecerUsuario(user.id); // login em memória (lib/session.ts): relê o cadastro no próximo pedido
    return NextResponse.json({ ok: true });
  }

  const sets: string[] = [];
  const params: any[] = [];
  if (name !== undefined) { sets.push('name = ?'); params.push(String(name).trim()); }
  if (company_name !== undefined) { sets.push('company_name = ?'); params.push(String(company_name).trim()); }
  if (!sets.length) return NextResponse.json({ error: 'Nenhum campo para atualizar.' }, { status: 400 });

  await d1Query(`UPDATE upfiy_users SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [...params, user.id]);
  esquecerUsuario(user.id); // nome/empresa novos aparecem já na próxima rota
  return NextResponse.json({ ok: true });
}
