import { postgres } from '/opt/shared.mjs';

const sql = postgres({ connection: { options: '-c search_path=run' } });
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

const messages = {
  400: 'Unknown engine',
  413: 'Max output size exceeded',
  503: 'Engine busy',
  504: 'Max time exceeded',
};

const failed = (statusCode, message = messages[statusCode] ?? 'Run failed') => ({
  statusCode,
  headers: { 'Content-Type': 'application/json; charset=UTF-8', 'Link': '</llms.txt>; rel="describedby"' },
  body: JSON.stringify({ message }),
});

export const handler = async (event) => {
  try {
    const batches = JSON.parse(event.body).map(b => String(Array.isArray(b) ? b[0] : b));
    if(batches.length > 1000) return failed(413, 'Max 1000 batches');
    if(batches.reduce((n,b) => n + Buffer.byteLength(b), 0) > 1024*1024) return failed(413, 'Max input size exceeded');
    const qp = event.queryStringParameters;
    const url = `https://run.dbfiddle.uk/?type=${qp.engine}_${qp.version+(Object.hasOwn(qp,'sample') ? `&sample=${qp.sample}` : '')}`;
    const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(event.body) };
    const response = await fetch(url, { method: "POST", body: event.body, headers });
    if(!response.ok) return failed(response.status);
    const result = await response.json();
    if(result.some(o => Buffer.byteLength(String(o)) > 1024*1024)) return failed(413);
    if([...batches,...result].reduce((n,s) => n + Buffer.byteLength(String(s)), 0) > 2000*1024) return failed(413, 'Max fiddle size exceeded');
    const [[data]] = await sql`
      with b as (select ${event.body}::text::jsonb j)
         , elems as (select el, ord from b, jsonb_array_elements(b.j) with ordinality t(el, ord))
      select save(${qp.engine},${qp.version},${qp?.sample ?? ''}
                , array(select case when jsonb_typeof(el)='array' then el->>0 else el#>>'{}' end
                        from elems order by ord)
                , array(select jsonb_array_elements(${result}))
                , ${event.requestContext.http.sourceIp}
                , ${event.headers?.['user-agent']}
                , array(select case when jsonb_typeof(el)='array' then el->>1 end
                        from elems order by ord))`.values();
    return { statusCode: 200, headers: { 'Content-Type': 'text/plain; charset=UTF-8', 'Link': '</llms.txt>; rel="describedby"' }, body: data.toString('base64url') };
  } catch {
    return failed(500);
  }
};
