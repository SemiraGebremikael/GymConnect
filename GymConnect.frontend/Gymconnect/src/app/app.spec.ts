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
      app.gym = { name: 'sats', city: 'Upplands Väsby', country: 'Sverige' };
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
