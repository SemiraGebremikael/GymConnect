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
    app.matches = true;
    expect(app.filtered.map((m) => m.id)).toEqual(['three', 'one']);
    app.matches = false;
    expect(app.filtered.map((m) => m.id)).toEqual(['one', 'two', 'three']);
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
