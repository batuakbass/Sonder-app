import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
const env = readFileSync('.env.local', 'utf8');
for (const l of env.split('\n')) { const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*)$/); if (m) process.env[m[1]] = m[2].trim().replace(/^[\x22\x27]|[\x22\x27]$/g, ''); }
const sb = createClient(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const USER_ID = process.argv[2];
if (!USER_ID) {
  console.error("Kullanım: node scripts/check-nolan.mjs <user-id>");
  process.exit(1);
}
// Nolan (525) check
const { data: nolan } = await sb.from('user_person_affinity').select('*').eq('user_id', USER_ID).eq('ext_id', '525').eq('person_type', 'director').maybeSingle();
console.log('Nolan (525):', nolan ? JSON.stringify(nolan, null, 2) : 'YOK');
// Top 20 director
const { data: top } = await sb.from('user_person_affinity').select('ext_id, affinity_score, interaction_count').eq('user_id', USER_ID).eq('person_type', 'director').order('affinity_score', { ascending: false }).order('interaction_count', { ascending: false }).limit(20);
console.log('\nTop 20 director (after fix):');
for (const t of top) console.log(' ', t.ext_id, 'score=', t.affinity_score.toFixed(3), 'count=', t.interaction_count);
