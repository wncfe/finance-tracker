import copy
import unittest
import budget

class BudgetTests(unittest.TestCase):
    def test_batch_atomic_and_closed_week(self):
        snapshot=copy.deepcopy(self.state)
        items=[dict(date='2026-11-02',amount=10000,category='Кофейни'),dict(date='2026-12-01',amount=20000,category='Супермаркеты')]
        result=budget.apply(self.state,dict(type='expenses',items=items))
        self.assertEqual(len(result['months']['2026-11']['expenses']),1)
        self.assertEqual(len(result['months']['2026-12']['expenses']),1)
        self.assertEqual(self.state,snapshot)
        closed=budget.apply(self.state,dict(month='2026-11',week=0,type='close',mode='next'))
        before=copy.deepcopy(closed)
        with self.assertRaisesRegex(ValueError,'закрыта'):
            budget.apply(closed,dict(type='expenses',items=[items[1],dict(items[0],date='2026-11-01')]))
        self.assertEqual(closed,before)
        with self.assertRaises(ValueError):
            budget.apply(self.state,dict(type='expenses',items=[items[0],dict(items[1],amount=-1)]))
        self.assertEqual(self.state,snapshot)

    def setUp(self):
        from unittest.mock import patch
        clock=patch('budget.today_at',return_value='2026-12-31');clock.start();self.addCleanup(clock.stop)
        self.state=budget.apply({'months':{}},{'month':'2026-11','type':'budget','amount':300000})
    def act(self,**action):
        self.state=budget.apply(self.state,dict(month='2026-11',**action))
        return self.state['months']['2026-11']
    def test_close_overspent_week_drains_following_weeks(self):
        m=self.state['months']['2026-11']
        limits=[w['limit'] for w in m['weeks']]
        overspend=limits[0]+limits[1]+1000
        m=self.act(type='expense',week=0,date='2026-11-02',amount=overspend,category='Кофейни')
        m=self.act(type='close',week=0,mode='next')
        self.assertEqual(m['weeks'][0]['settled'],overspend)
        self.assertEqual(m['weeks'][1]['limit'],0)
        self.assertEqual(m['weeks'][2]['limit'],limits[2]-1000)
        self.assertEqual(m['weeks'][3:],[dict(w) for w in self.state['months']['2026-11']['weeks'][3:]])
        self.assertEqual(sum(budget.accounted(w) for w in m['weeks']),m['budget'])

    def test_close_last_two_weeks_when_month_is_overspent(self):
        month = '2026-11'
        initial = self.state
        weeks = initial['months'][month]['weeks']
        for mode in ('next', 'remaining', 'month'):
            with self.subTest(mode=mode):
                self.state = initial
                for i, week in enumerate(weeks):
                    extra = 100000 if i >= len(weeks) - 2 else 0
                    self.act(type='expense', week=i, date=f"{month}-{week['start']:02}",
                             amount=week['limit'] + extra, category='Кафе')
                    m = self.act(type='close', week=i, mode=mode)
                    if i == len(weeks) - 2:
                        self.assertEqual(m['weeks'][i]['settled'], week['limit'] + extra)
                        self.assertEqual(m['weeks'][-1]['limit'], 0)
                self.assertTrue(all(w['closed'] for w in m['weeks']))
                self.assertEqual(m['budget'], 300000)
                self.assertEqual(m['budget'] - budget.spent(m), -200000)

    def test_calendar_and_rounding(self):
        for year in range(2024,2028):
            for month in range(1,13):
                key=f'{year}-{month:02}'
                ws=budget.weeks(key)
                for total in (1,99,10000):
                    self.assertEqual(sum(budget.allocate(total,[w['days'] for w in ws])),total)
    def test_manual_limit_preserves_closed(self):
        m=self.act(type='close',week=0,mode='remaining')
        fixed=m['weeks'][0]['limit']
        m=self.act(type='limit',week=1,amount=80000)
        self.assertEqual(m['weeks'][0]['limit'],fixed)
        self.assertEqual(m['weeks'][1]['limit'],80000)
        self.assertEqual(sum(budget.accounted(w) for w in m['weeks']),300000)
    def test_close_requires_all_previous_weeks(self):
        for mode in ('next','remaining','month'):
            for i in range(1,len(self.state['months']['2026-11']['weeks'])):
                original=copy.deepcopy(self.state)
                with self.assertRaisesRegex(ValueError,'предыдущие'):
                    self.act(type='close',week=i,mode=mode)
                self.assertEqual(self.state,original)
        self.act(type='close',week=0,mode='next')
        self.act(type='close',week=1,mode='remaining')
        with self.assertRaises(ValueError): self.act(type='close',week=3,mode='next')
    def test_next_week_only(self):
        for expense in (1000,20000):
            s=budget.apply(self.state,{'month':'2026-11','type':'expense','week':0,'amount':expense,'date':'2026-11-01','category':'Кафе'})
            before=s['months']['2026-11']['weeks']
            result=budget.apply(s,{'month':'2026-11','type':'close','week':0,'mode':'next'})
            after=result['months']['2026-11']['weeks']
            self.assertEqual(after[1]['limit'],before[1]['limit']+before[0]['limit']-expense)
            self.assertEqual(after[2:],before[2:])
            self.assertEqual(sum(budget.accounted(w) for w in after),300000)
    def test_next_sequential_and_keeps_final_residual(self):
        for i in range(len(self.state['months']['2026-11']['weeks'])-1):
            self.act(type='close',week=i,mode='next')
        m=self.state['months']['2026-11']
        previous=m['weeks'][-1]['limit']
        m=self.act(type='close',week=len(m['weeks'])-1,mode='next')
        self.assertEqual(m['weeks'][-1]['limit'],previous)
    def test_overspending_rebalances(self):
        self.act(type='expense',week=0,amount=100000,date='2026-11-01',category='Кафе',note='Обед')
        m=self.act(type='close',week=0,mode='remaining')
        self.assertEqual(m['weeks'][0]['limit'],80000)
        self.assertEqual(m['weeks'][0]['limit']-budget.spent(m,0),-20000)
        self.assertEqual(sum(w['limit'] for w in m['weeks'][1:]),200000)
        original=m['weeks'][0]['limit']
        m=self.act(type='budget',amount=400000)
        self.assertEqual(m['weeks'][0]['limit'],original)
        self.assertEqual(sum(w['limit'] for w in m['weeks'][1:]),300000)
        m=self.act(type='limit',week=1,amount=50000)
        self.assertEqual(sum(w['limit'] for w in m['weeks'][1:]),300000)
        self.assertEqual(sum(budget.accounted(w) for w in m['weeks']),400000)
        with self.assertRaises(ValueError): self.act(type='expense',week=0,amount=1,date='2026-11-01',category='Кафе')
    def test_last_week_keeps_residual(self):
        for i in range(len(self.state['months']['2026-11']['weeks'])): self.act(type='close',week=i,mode='remaining')
        self.assertEqual(sum(budget.accounted(w) for w in self.state['months']['2026-11']['weeks']),300000)
    def test_transfer_is_rejected_without_mutation(self):
        before=copy.deepcopy(self.state)
        with self.assertRaisesRegex(ValueError,'больше не поддерживаются'):
            budget.apply(self.state,dict(type='transfer',month='2026-12',amount=200000))
        self.assertEqual(self.state,before)
        self.assertNotIn('incoming',self.state['months']['2026-11'])
    def test_transfer_and_budget_failure_atomic(self):
        snapshot=copy.deepcopy(self.state)
        with self.assertRaises(ValueError): self.act(type='limit',week=1,amount=9999999)
        self.assertEqual(snapshot,self.state)
        with self.assertRaises(ValueError): budget.apply(self.state,{'month':'2026-12','type':'transfer','amount':1})
    def test_invalid_date(self):
        with self.assertRaises(ValueError): self.act(type='expense',week=0,amount=1,date='2026-11-09',category='Кафе')

if __name__=='__main__': unittest.main()

class CorrectionTests(unittest.TestCase):
    def initial(self):
        state=budget.apply({'months':{}},dict(type='budget',month='2026-11',amount=300000))
        state=budget.apply(state,dict(type='expense',month='2026-11',week=0,date='2026-11-01',amount=12345,category='Кафе',note='История'))
        return budget.apply(state,dict(type='close',month='2026-11',week=0,mode='next'))

    def test_category_change_preserves_closed_week(self):
        state=self.initial(); before=copy.deepcopy(state)
        expense=state['months']['2026-11']['expenses'][0]
        changed=budget.apply(state,dict(type='recategorize',month='2026-11',week=0,id=expense['id'],category='Кофейни'))
        before['months']['2026-11']['expenses'][0]['category']='Кофейни'
        self.assertEqual(changed,before)
        self.assertEqual(state['months']['2026-11']['expenses'][0]['category'],'Кафе')

    def test_category_rejects_financial_fields(self):
        state=self.initial();expense=state['months']['2026-11']['expenses'][0]
        action=dict(type='recategorize',month='2026-11',week=0,id=expense['id'],category='Кофейни')
        for changes in [dict(amount=999),dict(date='2026-11-02'),dict(category='unknown'),dict(id='missing'),dict(week=1),dict(note='new')]:
            with self.assertRaises(ValueError):budget.apply(state,dict(action,**changes))

    def test_reopen_is_rejected(self):
        for state in [self.initial(),budget.apply({'months':{}},dict(type='budget',month='2026-11',amount=100))]:
            snapshot=copy.deepcopy(state)
            with self.assertRaises(ValueError):budget.apply(state,dict(type='reopen',month='2026-11',week=0))
            self.assertEqual(state,snapshot)
