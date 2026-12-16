import { TestBed } from '@angular/core/testing';
import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('returns to all members when the logo is clicked with a filtered chat open', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    app.me = {
      id: 'me',
      fullName: 'Test',
      gym: 'SATS',
      city: 'Uppsala',
      branch: 'Centrum',
      country: 'Sverige',
      nextGymChangeAt: null,
    };
    app.members = [{ id: 'peer', fullName: 'Alex', unreadCount: 0 }];
    app.selected = app.members[0];
    app.query = 'Kim';
    app.onlyUnread = true;
    fixture.detectChanges();
    const original = location.href;
    try {
      fixture.nativeElement.querySelector('.logo span').click();
      expect(location.hash).toBe('#chattar');
    } finally {
      history.replaceState(history.state, '', original);
    }
    fixture.detectChanges();
    expect(app.selected).toBeUndefined();
    expect(fixture.nativeElement.querySelector('.person')?.textContent).toContain('Alex');
  });

  it('opens partner matching from the header while chatting', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    app.me = {
      id: 'me',
      fullName: 'Test',
      gym: 'SATS',
      city: 'Uppsala',
      branch: 'Centrum',
      country: 'Sverige',
      nextGymChangeAt: null,
    };
    app.selected = { id: 'other', fullName: 'Alex' };
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.chatHead')?.textContent).not.toContain('Bjud in');
    expect(root.querySelector('aside .community-nav')).toBeNull();
    const buttons = root.querySelectorAll<HTMLButtonElement>('header .logo + nav button');
    expect(buttons[1].textContent).toContain('Gruppträning');
    const original = location.href;
    try {
      buttons[0].click();
      fixture.detectChanges();
      expect(app.selected).toBeUndefined();
      expect(app.matches).toBeTrue();
      expect(root.querySelector('.partners')).toBeTruthy();
      expect(location.hash).toBe('#traningspartner');
      expect(root.querySelector('aside')).toBeNull();
    } finally {
      history.replaceState(history.state, '', original);
    }
  });

  it('opens home from the profile even without an area', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    app.me = {
      id: 'me',
      fullName: 'Test',
      gym: 'SATS',
      city: 'Uppsala',
      branch: '',
      country: 'Sverige',
      nextGymChangeAt: null,
    };
    app.profileOpen = true;
    fixture.detectChanges();
    const original = location.href;
    try {
      fixture.nativeElement.querySelector('.logo').click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.home .area-prompt')).toBeTruthy();
      expect(fixture.nativeElement.querySelector('.profile-card')).toBeNull();
      expect(app.gymStep).toBe('view');
    } finally {
      history.replaceState(history.state, '', original);
    }
  });

  it('updates members once per click and keeps the list if a retry fails', async () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    app.me = {
      id: 'me',
      fullName: 'Test',
      gym: 'SATS',
      city: 'Uppsala',
      branch: 'Centrum',
      country: 'Sverige',
      nextGymChangeAt: null,
    };
    const member = { id: 'peer', fullName: 'Alex', unreadCount: 0 };
    const request = spyOn(window, 'fetch').and.resolveTo(Response.json([member]));
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('.refresh-control button');
    const refresh = spyOn(app, 'refresh').and.callThrough();
    button.click();
    button.click();
    expect(app.refreshState).toBe('loading');
    expect(request).toHaveBeenCalledTimes(1);
    await refresh.calls.first().returnValue;
    expect(app.refreshState).toBe('done');
    fixture.detectChanges();
    expect(app.members).toEqual([member]);
    request.and.rejectWith(new TypeError());
    await app.refresh(true);
    expect(app.refreshState).toBe('failed');
    expect(app.members).toEqual([member]);
  });

  it('shows the correct training request action for the host, a peer and a booked pair', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    app.me = {
      id: 'me',
      fullName: 'Alex',
      gym: 'SATS',
      city: 'Uppsala',
      branch: 'Centrum',
      country: 'Sverige',
      nextGymChangeAt: null,
    };
    app.matches = true;
    app.members = [{ id: 'peer', fullName: 'Kim', unreadCount: 0 }];
    const request = {
      id: 'one',
      title: 'Benpass',
      host: 'me',
      partner: null,
      start: '2030-01-01T10:00:00Z',
    };
    const actions = () => {
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('.request-actions').textContent;
    };
    app.requests = [request];
    expect(actions()).toContain('Ta bort förfrågan');
    expect(actions()).not.toContain('Jag vill träna med dig');
    app.requests = [{ ...request, host: 'peer' }];
    expect(actions()).toContain('Jag vill träna med dig');
    app.requests = [{ ...request, partner: 'peer' }];
    expect(actions()).toContain('Öppna chatt');
    expect(actions()).toContain('Avboka');
    const started = { ...request, host: 'peer', start: new Date(Date.now() - 60000).toISOString() };
    app.requests = [started];
    expect(actions()).not.toContain('Jag vill träna med dig');
    expect(fixture.nativeElement.querySelector('.request-grid').textContent).toContain(
      'Passet har startat',
    );
    app.requests = [{ ...started, partner: 'me' }];
    expect(actions()).toContain('Öppna chatt');
  });

  it('only matches people seeking a partner and ranks common preferences first', () => {
    const app = TestBed.createComponent(App).componentInstance;
    app.me = {
      id: 'me',
      fullName: 'Test',
      gym: 'SATS',
      city: 'Uppsala',
      branch: 'Centrum',
      country: 'Sverige',
      nextGymChangeAt: null,
      goal: 'Kondition',
      schedule: 'Kväll',
      level: 'Van',
    };
    app.members = [
      { id: 'one', fullName: 'Alex', unreadCount: 0, seeking: true, goal: 'Kondition' },
      {
        id: 'two',
        fullName: 'Kim',
        unreadCount: 0,
        seeking: false,
        goal: 'Kondition',
        schedule: 'Kväll',
        level: 'Van',
      },
      {
        id: 'three',
        fullName: 'Pat',
        unreadCount: 0,
        seeking: true,
        goal: 'Kondition',
        schedule: 'Kväll',
      },
    ];
    expect(app.partners.map((m) => m.id)).toEqual(['three', 'one']);
    app.partnerTime = 'Kväll';
    expect(app.partners.map((m) => m.id)).toEqual(['three']);
    app.partnerGoal = 'Rörlighet';
    expect(app.partners).toEqual([]);
    expect(app.filtered.map((m) => m.id)).toEqual(['one', 'two', 'three']);
  });

  for (const [label, host, joined] of [
    ['Ställ in', 'me', true],
    ['Lämna', 'peer', true],
    ['Tacka nej', 'peer', false],
  ] as const) {
    it('confirms ' + label + ' inside the app and supports cancellation', async () => {
      const fixture = TestBed.createComponent(App);
      const app = fixture.componentInstance;
      app.me = {
        id: 'me',
        fullName: 'Alex',
        gym: 'SATS',
        city: 'Solna',
        branch: 'Centrum',
        country: 'Sverige',
        nextGymChangeAt: null,
      };
      app.workouts = [
        {
          id: 'one',
          title: 'Benpass',
          host,
          joined,
          participants: [host],
          start: '2030-01-01T10:00:00Z',
        },
      ];
      spyOn(app, 'loadWorkouts').and.resolveTo();
      const request = spyOn(window, 'fetch').and.resolveTo(Response.json({}));
      const perform = spyOn(app, 'perform').and.callThrough();
      const click = (selector: string) => {
        fixture.nativeElement.querySelector(selector).click();
        fixture.detectChanges();
      };
      fixture.detectChanges();
      click('header nav button:last-child');
      expect(fixture.nativeElement.querySelector('dialog .danger').textContent.trim()).toBe(label);
      click('dialog .danger');
      click('dialog .soft');
      expect(request).not.toHaveBeenCalled();
      click('dialog .danger');
      click('dialog .danger');
      await perform.calls.mostRecent().returnValue;
      expect(request).toHaveBeenCalledOnceWith(
        '/api/workouts/one/answer',
        jasmine.objectContaining({ body: JSON.stringify({ join: false }) }),
      );
      expect(app.panel).toBe('workouts');
      expect(app.workouts).toEqual([]);
      app.closePanel();
    });
  }

  it('shows unread incoming posts and read receipts on the group page', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    app.me = {
      id: 'me',
      fullName: 'Alex',
      gym: 'SATS',
      city: 'Uppsala',
      branch: 'Centrum',
      country: 'Sverige',
      nextGymChangeAt: null,
    };
    app.members = [{ id: 'peer', fullName: 'Kim', unreadCount: 0 }];
    app.group = {
      id: 'one',
      title: 'Benpass',
      host: 'me',
      joined: true,
      participants: ['me', 'peer'],
      start: '2030-01-01T10:00:00Z',
      unread: 1,
    };
    app.workouts = [app.group];
    const post = {
      id: 'p1',
      author: 'me',
      created: '2030-01-01T09:00:00Z',
      text: 'Hej',
      unread: false,
      seen: true,
      image: '',
      isDeparture: false,
    };
    app.posts = [post, { ...post, id: 'p2', author: 'peer', seen: false, unread: true }];
    fixture.detectChanges();
    const page = fixture.nativeElement.querySelector('.group-page');
    expect(app.groupUnread).toBe(1);
    expect(page.querySelector('.posts .mine').textContent).toContain('✓✓ Läst');
    expect(page.querySelector('[data-group-unread="p2"]').textContent).toContain('Kim');
    expect(page.querySelectorAll('.posts .seen').length).toBe(1);
  });

  it('refreshes a cached group on entry and counts the fourth participant', async () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    app.me = {
      id: 'me',
      fullName: 'Alex',
      gym: 'SATS',
      city: 'Uppsala',
      branch: 'Centrum',
      country: 'Sverige',
      nextGymChangeAt: null,
    };
    const cached = {
      id: 'one',
      title: 'Benpass',
      host: 'me',
      joined: true,
      participants: ['me', 'b', 'c'],
      start: '2030-01-01T10:00:00Z',
    };
    app.workouts = [cached];
    const current = { ...cached, participants: [...cached.participants, 'd'] };
    spyOn(window, 'fetch').and.resolveTo(Response.json([current]));
    spyOn(app, 'loadPosts').and.resolveTo();
    const members = spyOn(app, 'refresh').and.resolveTo();
    const refresh = spyOn(app, 'loadWorkouts').and.callThrough();
    const oldUrl = location.href;
    try {
      history.replaceState(null, '', '#grupp/one');
      app.navigateProfile();
      await refresh.calls.mostRecent().returnValue;
      fixture.detectChanges();
      const header = fixture.nativeElement.querySelector('.participants');
      expect(members).toHaveBeenCalled();
      expect(header.textContent).toContain('4 deltagare');
      expect(header.querySelectorAll('.avatar-stack i').length).toBe(4);
    } finally {
      history.replaceState(null, '', oldUrl);
    }
  });

  it('should render title', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('SAMMA GYM');
  });
});

describe('Registration errors', () => {
  for (const [status, message] of [
    [400, 'Kontrollera att alla fält'],
    [409, 'E-postadressen används redan'],
    [500, 'Serverfel (500)'],
    [502, 'Serverfel (502)'],
  ] as const) {
    it('explains HTTP ' + status + ' without clearing the form', async () => {
      const fixture = TestBed.createComponent(App);
      const app = fixture.componentInstance;
      app.register = true;
      app.firstName = 'Test';
      app.lastName = 'Test';
      app.gym = { name: 'sats', city: 'Upplands Väsby', branch: 'Sigma', country: 'Sverige' };
      app.email = 'test@example.test';
      app.password = 'test1234';
      spyOn(window, 'fetch').and.resolveTo(new Response('', { status }));
      await app.submit();
      expect(app.error).toContain(message);
      expect(app.gym.city).toBe('Upplands Väsby');
      expect(app.busy).toBeFalse();
    });
  }
});

describe('Conversation status', () => {
  it('distinguishes unread, opened and outgoing messages in the member list', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    app.me = {
      id: 'me',
      fullName: 'Test',
      gym: 'SATS',
      city: 'Uppsala',
      branch: 'Centrum',
      country: 'Sverige',
      nextGymChangeAt: null,
    };
    const createdAt = '2026-12-14T12:15:00Z';
    const lastMessage = { id: 'm', content: 'Hej', senderId: 'peer', createdAt, readAt: null };
    const member = { id: 'peer', fullName: 'Alex', unreadCount: 1, lastMessage };
    const status = () => {
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('.member-status').textContent;
    };
    app.members = [member];
    expect(status()).toContain('1 oläst');
    expect(fixture.nativeElement.querySelector('.person .dot')).toBeTruthy();
    app.members = [
      { ...member, unreadCount: 0, lastMessage: { ...lastMessage, readAt: createdAt } },
    ];
    expect(status()).toContain('Läst');
    expect(fixture.nativeElement.querySelector('.person .dot')).toBeNull();
    app.members = [{ ...member, unreadCount: 0, lastMessage: { ...lastMessage, senderId: 'me' } }];
    expect(status()).toContain('Ej sett');
    app.members[0].lastMessage!.readAt = createdAt;
    expect(status()).toContain('Läst');
  });
});
