// Adds missing realm roles and SYNTHETIC demo users to a Keycloak that already
// has the `titan` realm (Keycloak imports the realm file only into an empty
// database, so an existing installation does not pick up later additions).
//
//   node scripts/identity-sync.mjs
//
// Additive only: it creates what is missing and grants missing roles to the
// demo users it knows. It never deletes or changes a password of an existing
// user. Development and test installations only; it uses the Keycloak
// bootstrap administrator from .env.
import { accessAdminClient, roles, users } from '../infrastructure/docker/keycloak/identity-data.mjs';
import { config } from './lib/titan-client.mjs';

const REALM = 'titan';
const base = config.keycloakUrl;
const env = config.env;

async function adminToken() {
  const res = await fetch(`${base}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'password', client_id: 'admin-cli', username: env.KEYCLOAK_ADMIN ?? 'admin', password: env.KEYCLOAK_ADMIN_PASSWORD ?? '' }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`could not sign in to Keycloak as the bootstrap administrator: ${body.error_description ?? body.error ?? res.status}`);
  return body.access_token;
}

const token = await adminToken();

async function kc(method, path, body) {
  const res = await fetch(`${base}/admin/realms/${REALM}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok && res.status !== 409) throw new Error(`${method} ${path} -> ${res.status}: ${text}`);
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

let created = 0;
const note = (what) => {
  created += 1;
  console.log(`  + ${what}`);
};

console.log(`Synchronising demo identities with ${base} (realm ${REALM})...`);

const existingRoles = new Map((await kc('GET', '/roles?max=500')).body.map((r) => [r.name, r]));
for (const [name, description] of Object.entries(roles)) {
  if (existingRoles.has(name)) continue;
  await kc('POST', '/roles', { name, description });
  existingRoles.set(name, (await kc('GET', `/roles/${encodeURIComponent(name)}`)).body);
  note(`role ${name}`);
}

for (const [username, firstName, lastName, tenant, department, realmRoles] of users) {
  let [user] = (await kc('GET', `/users?username=${encodeURIComponent(username)}&exact=true`)).body;
  if (!user) {
    await kc('POST', '/users', {
      username,
      enabled: true,
      emailVerified: true,
      firstName,
      lastName,
      email: `${username}@titan.example`,
      attributes: { tenant_id: [tenant], ...(department ? { department: [department] } : {}) },
      credentials: [{ type: 'password', value: config.demoPassword, temporary: false }],
    });
    [user] = (await kc('GET', `/users?username=${encodeURIComponent(username)}&exact=true`)).body;
    note(`user ${username}`);
  }
  const held = new Set((await kc('GET', `/users/${user.id}/role-mappings/realm`)).body.map((r) => r.name));
  const missing = realmRoles.filter((r) => !held.has(r)).map((r) => ({ id: existingRoles.get(r).id, name: r }));
  if (missing.length) {
    await kc('POST', `/users/${user.id}/role-mappings/realm`, missing);
    note(`roles ${missing.map((m) => m.name).join(', ')} for ${username}`);
  }
}

// Role-administration client for tenant-service (added after the first release).
const secret = env[accessAdminClient.secretEnv];
if (!secret) {
  console.log(`  ! ${accessAdminClient.secretEnv} is not set in .env: skipping the ${accessAdminClient.clientId} client (role administration stays unavailable)`);
} else {
  let [client] = (await kc('GET', `/clients?clientId=${accessAdminClient.clientId}`)).body;
  if (!client) {
    await kc('POST', '/clients', {
      clientId: accessAdminClient.clientId,
      name: accessAdminClient.clientId,
      description: 'tenant-service role administration (Keycloak admin API only)',
      enabled: true,
      publicClient: false,
      clientAuthenticatorType: 'client-secret',
      secret,
      standardFlowEnabled: false,
      implicitFlowEnabled: false,
      directAccessGrantsEnabled: false,
      serviceAccountsEnabled: true,
    });
    [client] = (await kc('GET', `/clients?clientId=${accessAdminClient.clientId}`)).body;
    note(`client ${accessAdminClient.clientId}`);
  }
  // Keycloak 26.8+ accepts admin API calls only from tokens carrying the admin API audience,
  // which the built-in `kc-admin-api` client scope adds.
  const defaults = new Set((await kc('GET', `/clients/${client.id}/default-client-scopes`)).body.map((x) => x.name));
  if (!defaults.has('kc-admin-api')) {
    const scope = (await kc('GET', '/client-scopes')).body.find((x) => x.name === 'kc-admin-api');
    if (!scope) throw new Error('this Keycloak has no kc-admin-api client scope; role administration needs Keycloak 26.8 or later');
    await kc('PUT', `/clients/${client.id}/default-client-scopes/${scope.id}`);
    note(`client scope kc-admin-api for ${accessAdminClient.clientId}`);
  }
  const account = (await kc('GET', `/clients/${client.id}/service-account-user`)).body;
  const [management] = (await kc('GET', '/clients?clientId=realm-management')).body;
  const heldClientRoles = new Set((await kc('GET', `/users/${account.id}/role-mappings/clients/${management.id}`)).body.map((r) => r.name));
  const wanted = [];
  for (const name of accessAdminClient.realmManagementRoles) {
    if (!heldClientRoles.has(name)) wanted.push((await kc('GET', `/clients/${management.id}/roles/${name}`)).body);
  }
  if (wanted.length) {
    await kc('POST', `/users/${account.id}/role-mappings/clients/${management.id}`, wanted.map((r) => ({ id: r.id, name: r.name })));
    note(`realm-management roles ${wanted.map((r) => r.name).join(', ')} for ${accessAdminClient.clientId}`);
  }
}

console.log(`Identity sync complete: ${created} change(s)${created === 0 ? ' (everything already existed)' : ''}.`);
