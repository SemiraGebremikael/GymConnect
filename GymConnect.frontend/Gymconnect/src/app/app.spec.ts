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
    expect(status()).toContain('Seen');
  });
});
