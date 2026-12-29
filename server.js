const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 10000;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('localhost') ? { rejectUnauthorized: false } : false });
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '30kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 180, standardHeaders: true, legacyHeaders: false }));

const query = (sql, params=[]) => pool.query(sql, params);
const tokenFor = u => jwt.sign({ id: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
function auth(req,res,next) {
  const token = (req.headers.authorization || '').replace(/^Bearer /,'');
  try { req.user = jwt.verify(token, process.env.JWT_SECRET); next(); }
  catch { return res.status(401).json({ error: 'Please sign in to continue.' }); }
}
const admin = (req,res,next) => req.user.role === 'admin' ? next() : res.status(403).json({error:'Administrator access required.'});
const clean = v => String(v || '').trim();
app.get('/api/health', async (req,res) => { try { await query('SELECT 1'); res.json({ok:true,service:'CAMPUS CASH'}); } catch { res.status(503).json({ok:false}); } });

app.post('/api/auth/register', async (req,res) => {
 try {
  const {name,email,phone,password,university='Kenyatta University'} = req.body;
  if (!clean(name) || !/^\S+@\S+\.\S+$/.test(clean(email)) || !/^\+?\d{10,15}$/.test(clean(phone)) || String(password||'').length < 8) return res.status(400).json({error:'Enter your name, valid email, phone and a password of at least 8 characters.'});
  const hash = await bcrypt.hash(password,12);
  const r = await query('INSERT INTO users(name,email,phone,password_hash,university) VALUES($1,$2,$3,$4,$5) RETURNING id,name,email,phone,university,role',[clean(name),clean(email).toLowerCase(),clean(phone),hash,clean(university)]);
  res.status(201).json({token:tokenFor(r.rows[0]),user:r.rows[0]});
 } catch(e) { res.status(e.code==='23505'?409:500).json({error:e.code==='23505'?'That email or phone is already registered.':'Registration could not be completed.'}); }
});
app.post('/api/auth/login', async (req,res) => {
 try {
  const r=await query('SELECT * FROM users WHERE email=$1',[clean(req.body.email).toLowerCase()]);
  if(!r.rowCount || !await bcrypt.compare(String(req.body.password||''),r.rows[0].password_hash)) return res.status(401).json({error:'Incorrect email or password.'});
  const {password_hash,...user}=r.rows[0]; res.json({token:tokenFor(user),user});
 } catch { res.status(500).json({error:'Sign in is temporarily unavailable.'}); }
});
app.get('/api/me',auth,async(req,res)=>{const r=await query('SELECT id,name,email,phone,university,role,created_at FROM users WHERE id=$1',[req.user.id]);res.json(r.rows[0]||{});});

app.get('/api/surveys',auth,async(req,res)=>{const r=await query("SELECT id,title,description,reward_kes,sponsor,slots,premium_only FROM surveys WHERE status='open' ORDER BY created_at DESC");res.json(r.rows);});
app.post('/api/surveys/:id/submit',auth,async(req,res)=>{
 try {
  const survey=await query("SELECT * FROM surveys WHERE id=$1 AND status='open'",[req.params.id]);
  if(!survey.rowCount)return res.status(404).json({error:'Survey unavailable.'});
  if(survey.rows[0].premium_only){const m=await query("SELECT 1 FROM memberships WHERE user_id=$1 AND status='active' AND expires_at>NOW()",[req.user.id]);if(!m.rowCount)return res.status(403).json({error:'An active premium membership is required.'});}
  const r=await query('INSERT INTO survey_submissions(survey_id,user_id,response) VALUES($1,$2,$3) RETURNING id',[req.params.id,req.user.id,JSON.stringify(req.body.response||{})]);
  res.status(201).json({message:'Submitted for sponsor review. Your reward is pending until approved.',id:r.rows[0].id});
 }catch(e){res.status(e.code==='23505'?409:500).json({error:e.code==='23505'?'You have already submitted this survey.':'Submission failed.'});}
});
app.get('/api/jobs',async(req,res)=>{const r=await query("SELECT j.id,j.title,j.category,j.description,j.budget_kes,j.created_at,u.name AS client FROM jobs j JOIN users u ON u.id=j.client_id WHERE j.status='open' ORDER BY j.created_at DESC");res.json(r.rows);});
app.post('/api/jobs',auth,async(req,res)=>{
 const {title,category,description,budget_kes}=req.body;
 if(!clean(title)||!clean(category)||!clean(description)||!Number.isInteger(Number(budget_kes))||Number(budget_kes)<1)return res.status(400).json({error:'Complete all job details and enter a valid budget.'});
 const r=await query('INSERT INTO jobs(client_id,title,category,description,budget_kes) VALUES($1,$2,$3,$4,$5) RETURNING id',[req.user.id,clean(title),clean(category),clean(description),Number(budget_kes)]);
 res.status(201).json({message:'Job sent to moderation before publishing.',id:r.rows[0].id});
});
app.post('/api/jobs/:id/apply',auth,async(req,res)=>{
 if(!clean(req.body.pitch))return res.status(400).json({error:'Add a short application message.'});
 try{await query('INSERT INTO applications(job_id,student_id,pitch) VALUES($1,$2,$3)',[req.params.id,req.user.id,clean(req.body.pitch)]);res.status(201).json({message:'Application submitted.'});}
 catch(e){res.status(e.code==='23505'?409:500).json({error:'Could not submit application.'});}
});
app.get('/api/wallet',auth,async(req,res)=>{
 const r=await query("SELECT COALESCE(SUM(amount_kes) FILTER(WHERE status='available'),0)::int AS available,COALESCE(SUM(amount_kes) FILTER(WHERE status='pending'),0)::int AS pending FROM wallet_transactions WHERE user_id=$1",[req.user.id]);
 const tx=await query('SELECT amount_kes,kind,status,description,created_at FROM wallet_transactions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 30',[req.user.id]);
 res.json({...r.rows[0],transactions:tx.rows});
});
app.post('/api/payouts',auth,async(req,res)=>{
 const amount=Number(req.body.amount),phone=clean(req.body.phone);
 if(!Number.isInteger(amount)||amount<100||!/^\+?\d{10,15}$/.test(phone))return res.status(400).json({error:'Minimum withdrawal is KSh 100. Enter a valid M-Pesa number.'});
 const c=await pool.connect();
 try{await c.query('BEGIN');const bal=await c.query("SELECT COALESCE(SUM(amount_kes),0)::int AS b FROM wallet_transactions WHERE user_id=$1 AND status='available'",[req.user.id]);if(bal.rows[0].b<amount){await c.query('ROLLBACK');return res.status(400).json({error:'Insufficient available balance.'});}
 await c.query("INSERT INTO wallet_transactions(user_id,amount_kes,kind,status,description) VALUES($1,$2,'payout_reserve','pending','Payout request reserve')",[req.user.id,-amount]);
 await c.query('INSERT INTO payout_requests(user_id,amount_kes,phone) VALUES($1,$2,$3)',[req.user.id,amount,phone]);await c.query('COMMIT');res.status(201).json({message:'Payout request received. No withdrawal fee is charged.'});
 }catch{await c.query('ROLLBACK');res.status(500).json({error:'Payout request failed.'});}finally{c.release();}
});

app.get('/api/admin/overview',auth,admin,async(req,res)=>{
 const [users,surveys,jobs,submissions,payouts]=await Promise.all([
 query('SELECT COUNT(*)::int n FROM users'),query("SELECT COUNT(*)::int n FROM surveys WHERE status='open'"),query("SELECT COUNT(*)::int n FROM jobs WHERE status='pending'"),query("SELECT COUNT(*)::int n FROM survey_submissions WHERE status='pending'"),query("SELECT COUNT(*)::int n FROM payout_requests WHERE status='pending'")]);
 res.json({users:users.rows[0].n,openSurveys:surveys.rows[0].n,pendingJobs:jobs.rows[0].n,pendingSubmissions:submissions.rows[0].n,pendingPayouts:payouts.rows[0].n});
});
app.post('/api/admin/surveys',auth,admin,async(req,res)=>{
 const {title,description,sponsor,reward_kes=50,slots=0,premium_only=false}=req.body;
 if(!clean(title)||!clean(description)||!clean(sponsor)||!Number.isInteger(Number(reward_kes))||Number(reward_kes)<1)return res.status(400).json({error:'Valid survey title, description, sponsor and reward required.'});
 const r=await query("INSERT INTO surveys(title,description,sponsor,reward_kes,slots,premium_only,status) VALUES($1,$2,$3,$4,$5,$6,'open') RETURNING id",[clean(title),clean(description),clean(sponsor),Number(reward_kes),Number(slots)||0,!!premium_only]);
 res.status(201).json({id:r.rows[0].id,message:'Survey published. Confirm sponsor funding before approving rewards.'});
});
app.post('/api/admin/submissions/:id/approve',auth,admin,async(req,res)=>{
 const c=await pool.connect();try{await c.query('BEGIN');const s=await c.query("UPDATE survey_submissions SET status='approved' WHERE id=$1 AND status='pending' RETURNING user_id,survey_id",[req.params.id]);if(!s.rowCount){await c.query('ROLLBACK');return res.status(404).json({error:'Pending submission not found.'});}
 const v=await c.query('SELECT reward_kes FROM surveys WHERE id=$1',[s.rows[0].survey_id]);await c.query("INSERT INTO wallet_transactions(user_id,amount_kes,kind,status,description,reference) VALUES($1,$2,'survey_reward','available','Approved sponsored survey reward',$3)",[s.rows[0].user_id,v.rows[0].reward_kes,'survey-'+req.params.id]);await c.query('COMMIT');res.json({message:'Reward credited. Ensure sponsor funds have cleared.'});}catch{await c.query('ROLLBACK');res.status(500).json({error:'Approval failed.'});}finally{c.release();}
});
app.post('/api/admin/jobs/:id/approve',auth,admin,async(req,res)=>{const r=await query("UPDATE jobs SET status='open' WHERE id=$1 AND status='pending' RETURNING id",[req.params.id]);if(!r.rowCount)return res.status(404).json({error:'Pending job not found.'});res.json({message:'Job published.'});});

async function init(){
 if(!process.env.JWT_SECRET)throw new Error('JWT_SECRET is required');
 const schema=fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8');await query(schema);
 if(process.env.ADMIN_EMAIL&&process.env.ADMIN_PASSWORD){
  const email=process.env.ADMIN_EMAIL.toLowerCase();const exists=await query('SELECT id FROM users WHERE email=$1',[email]);
  if(!exists.rowCount){const hash=await bcrypt.hash(process.env.ADMIN_PASSWORD,12);await query("INSERT INTO users(name,email,phone,password_hash,role) VALUES('CAMPUS CASH Admin',$1,'0000000000',$2,'admin')",[email,hash]);}
 }
 app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
 app.listen(PORT,'0.0.0.0',()=>console.log('CAMPUS CASH listening on '+PORT));
}
init().catch(e=>{console.error('Startup failed:',e.message);process.exit(1);});
