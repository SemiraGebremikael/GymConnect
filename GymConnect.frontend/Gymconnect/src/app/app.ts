import { Component, HostListener, afterNextRender, NgZone, OnDestroy } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HubConnection, HubConnectionBuilder, HttpTransportType } from '@microsoft/signalr';

interface Workout {
  id: string;
  title: string;
  host: string;
  start: string;
  joined: boolean;
  participants: string[];
}
interface GroupPost {
  id: string;
  author: string;
  created: string;
  text: string;
}
interface Member {
  photo?: string;
  goal?: string;
  level?: string;
  schedule?: string;
  seeking?: boolean;
  bio?: string;
  online?: boolean;
  id: string;
  fullName: string;
}
interface Conversation extends Member {
  unreadCount: number;
  lastMessage?: {
    id: string;
    senderId: string;
    content: string;
    createdAt: string;
    readAt: string | null;
  };
}
interface Receipt {
  id: string;
  readAt: string;
}
interface Profile extends Member {
  firstName?: string;
  lastName?: string;
  emailVerified?: boolean;
  showOnline?: boolean;
  gym: string;
  city: string;
  branch: string;
  country: string;
  nextGymChangeAt: string | null;
}
interface Message {
  image?: string;
  id: string;
  sender: Member;
  receiver: Member;
  content: string;
  createdAt: string;
  readAt: string | null;
}

@Component({
  selector: 'app-root',
  imports: [FormsModule, DatePipe],
  templateUrl: './app.html',
})
export class App implements OnDestroy {
  panel = '';
  panelError = '';
  notice = '';
  working = false;
  form: Partial<Profile> = {};
  blocks: Member[] = [];
  code = '';
  secret = '';
  reason = '';
  typingId = '';
  typingUntil = 0;
  lastTyped = 0;
  image = '';
  showTools = false;
  alerts = false;
  light = false;
  matches = false;
  workouts: Workout[] = [];
  group?: Workout;
  posts: GroupPost[] = [];
  postText = '';
  invitees: string[] = [];
  title = '';
  start = '';
  private workoutVersion = 0;
  private postVersion = 0;
  private modalVersion = 0;
  get currentPeer() {
    return this.members.find((m) => m.id === this.selected?.id) ?? this.selected;
  }
  get pendingWorkouts() {
    return this.workouts.filter((w) => !w.joined && Date.parse(w.start) > Date.now()).length;
  }
  get typing() {
    return this.typingId === this.selected?.id && Date.now() < this.typingUntil;
  }
  get dialog() {
    return document.querySelector<HTMLDialogElement>('#community');
  }
  memberName(id: string) {
    return id === this.me?.id
      ? 'Du'
      : (this.members.find((m) => m.id === id)?.fullName ?? 'Tidigare medlem');
  }

  openPanel(panel: string) {
    this.modalVersion++;
    this.panel = panel;
    this.notice = this.panelError = this.reason = this.secret = this.code = '';
    this.working = false;
    if (panel === 'profile') this.form = { ...this.me };
    if (panel === 'settings') {
      this.blocks = [];
      void this.perform(async () => {
        this.blocks = await this.api<Member[]>('community/blocks');
      });
    }
    if (panel === 'workouts') {
      this.group = undefined;
      this.posts = [];
      void this.loadWorkouts();
    }
    if (panel === 'invite') {
      this.invitees = this.selected ? [this.selected.id] : [];
      this.title = this.start = '';
    }
    this.dialog?.showModal();
    this.dialog?.scrollTo(0, 0);
  }
  closePanel() {
    this.modalVersion++;
    this.dialog?.close();
    this.panel = this.secret = this.code = this.reason = this.postText = '';
    this.scheduleRead();
    this.group = undefined;
    this.form = {};
    this.blocks = [];
    this.posts = [];
    this.working = false;
  }
  async perform(action: () => Promise<void>) {
    if (this.working) return;
    const version = this.modalVersion;
    this.working = true;
    this.notice = this.panelError = '';
    try {
      await action();
    } catch (e) {
      if (version === this.modalVersion)
        this.panelError =
          e instanceof Error && !(e instanceof TypeError)
            ? e.message
            : 'Ingen kontakt med servern. Försök igen.';
    } finally {
      if (version === this.modalVersion) this.working = false;
    }
  }
  account(action: string) {
    void this.perform(async () => {
      const token = this.token;
      await this.api('account/' + action, {
        email: this.email.trim(),
        value: this.code.trim(),
        password: this.secret,
      });
      if (token !== this.token) return;
      this.secret = this.code = '';
      if (action === 'delete') {
        this.logout();
        return;
      }
      if (action === 'forgot' || action === 'verify') {
        this.panel = action === 'forgot' ? 'reset' : 'confirm';
        this.notice =
          action === 'forgot'
            ? 'Om kontot finns får du en kod via e-post. Den gäller i 15 minuter.'
            : 'Kontrollera din e-post. Koden gäller i 15 minuter.';
      } else if (action === 'reset') {
        this.register = false;
        this.panel = 'complete';
        this.notice = 'Lösenordet är ändrat. Logga in med det nya lösenordet.';
      } else {
        await this.syncProfile();
        this.openPanel('settings');
        this.notice = 'Din e-postadress är verifierad.';
      }
    });
  }
  saveProfile() {
    void this.perform(async () => {
      const { firstName, lastName, bio, photo, goal, level, schedule, seeking, showOnline } =
        this.form;
      await this.api('community/profile', {
        firstName,
        lastName,
        bio,
        photo,
        goal,
        level,
        schedule,
        seeking,
        showOnline,
      });
      await this.syncProfile();
      this.closePanel();
    });
  }
  act(action: string, target: string) {
    void this.perform(async () => {
      await this.api('community/action', { action, target, reason: this.reason });
      if (action === 'report') {
        this.panel = 'complete';
        this.notice = 'Din rapport har sparats för granskning.';
        return;
      }
      if (action === 'unblock') this.blocks = this.blocks.filter((b) => b.id !== target);
      else {
        this.closePanel();
        this.select();
        this.drafts.delete(target);
      }
      await this.refresh();
      await this.loadWorkouts();
    });
  }
  async picture(input: HTMLInputElement, profile: boolean) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const peer = this.selected,
      version = this.modalVersion;
    try {
      if (!['image/jpeg', 'image/webp', 'image/png'].includes(file.type) || file.size > 8000000)
        throw Error();
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, (profile ? 148 : 900) / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      let value = '';
      for (const q of [0.8, 0.6, 0.4, 0.25]) {
        value = canvas.toDataURL('image/jpeg', q);
        if (value.length <= (profile ? 32000 : 280000)) {
          if (profile && version === this.modalVersion) this.form.photo = value;
          if (!profile && peer === this.selected) this.image = value;
          this.panelError = this.error = '';
          return;
        }
      }
      throw Error();
    } catch {
      const msg = 'Välj en mindre JPG-, PNG- eller WebP-bild (max 8 MB).';
      if (profile) this.panelError = msg;
      else this.error = msg;
    }
  }
  typingNow() {
    if (!this.selected || Date.now() - this.lastTyped < 2000 || !this.draft.trim()) return;
    this.lastTyped = Date.now();
    void this.api('community/typing', { target: this.selected.id, action: 'typing' }).catch(
      () => {},
    );
  }
  toggleTheme() {
    this.light = !this.light;
    document.documentElement.classList.toggle('light', this.light);
    localStorage.setItem('gym-theme', this.light ? 'light' : 'dark');
  }
  async toggleAlerts() {
    if (
      !this.alerts &&
      (!('Notification' in window) || (await Notification.requestPermission()) !== 'granted')
    ) {
      this.panelError =
        'Tillåt notiser i webbläsaren. Vissa webbläsare kräver att appen öppnas i en egen flik.';
      return;
    }
    this.alerts = !this.alerts;
    sessionStorage.setItem('gym-alerts', String(this.alerts));
  }
  notify(text: string) {
    if (
      this.alerts &&
      document.hidden &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification('GymConnect', { body: text });
      } catch {
        this.alerts = false;
      }
    }
  }
  score(m: Member) {
    return [
      m.goal && m.goal === this.me?.goal,
      m.schedule && m.schedule === this.me?.schedule,
      m.level && m.level === this.me?.level,
    ].filter(Boolean).length;
  }
  async loadWorkouts() {
    const version = ++this.workoutVersion;
    if (!this.me?.branch) {
      this.workouts = [];
      return;
    }
    try {
      const list = await this.api<Workout[]>('workouts');
      if (version !== this.workoutVersion) return;
      const previous = this.workouts;
      this.workouts = list.sort(
        (a, b) => +(Date.parse(a.start) < Date.now()) - +(Date.parse(b.start) < Date.now()),
      );
      if (list.some((w) => !w.joined && !previous.some((old) => old.id === w.id)))
        this.notify('Ny inbjudan till ett träningspass');
      if (this.panel === 'group' && this.group) {
        if (!list.some((w) => w.id === this.group?.id && w.joined)) {
          this.openPanel('workouts');
          return;
        }
        await this.loadPosts(this.group.id);
      }
    } catch {
      if (this.panel === 'workouts' || this.panel === 'group')
        this.panelError = 'Kunde inte hämta passen.';
    }
  }
  toggleInvite(id: string) {
    this.invitees = this.invitees.includes(id)
      ? this.invitees.filter((i) => i !== id)
      : [...this.invitees, id];
  }
  invite() {
    void this.perform(async () => {
      await this.api('workouts', {
        members: this.invitees,
        title: this.title,
        start: new Date(this.start).toISOString(),
      });
      this.openPanel('workouts');
      this.notice = 'Inbjudan skickad.';
    });
  }
  respond(w: Workout, join: boolean) {
    if (
      !join &&
      !window.confirm(
        w.host === this.me?.id
          ? 'Ställa in passet och ta bort gruppchatten?'
          : 'Lämna eller tacka nej till passet?',
      )
    )
      return;
    void this.perform(async () => {
      await this.api('workouts/' + w.id + '/answer', { join });
      await this.loadWorkouts();
    });
  }
  openGroup(w: Workout) {
    this.group = w;
    this.posts = [];
    this.postText = '';
    this.openPanel('group');
    void this.loadPosts(w.id);
  }
  async loadPosts(id: string) {
    const version = ++this.postVersion;
    try {
      const posts = await this.api<GroupPost[]>('workouts/' + id + '/posts');
      if (this.panel === 'group' && this.group?.id === id && version === this.postVersion) {
        const changed = posts.at(-1)?.id !== this.posts.at(-1)?.id;
        this.posts = posts;
        if (changed)
          requestAnimationFrame(() =>
            document
              .querySelector('.posts article:last-child')
              ?.scrollIntoView({ block: 'nearest' }),
          );
      }
    } catch {
      if (this.group?.id === id) this.panelError = 'Kunde inte hämta gruppchatten.';
    }
  }
  sendPost() {
    const id = this.group?.id;
    if (!id) return;
    void this.perform(async () => {
      await this.api('workouts/' + id + '/posts', { text: this.postText });
      if (this.group?.id === id) {
        this.postText = '';
        await this.loadPosts(id);
      }
    });
  }
  register = false;
  busy = false;
  sending = false;
  error = '';
  email = '';
  password = '';
  firstName = '';
  lastName = '';
  gym = { name: '', city: '', branch: '', country: 'Sverige' };
  me?: Profile;
  members: Conversation[] = [];
  selected?: Member;
  onlyUnread = false;
  private refreshId = 0;
  private refreshTimer?: number;
  refreshState: 'idle' | 'loading' | 'done' | 'failed' = 'idle';
  private readTimer?: number;
  private pending = new Set<string>();
  private drafts = new Map<string, string>();
  private dateFormat = new Intl.DateTimeFormat('sv-SE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  day(timestamp: string) {
    return this.dateFormat.format(new Date(timestamp));
  }
  dayLabel(timestamp: string) {
    const today = new Date();
    const day = this.day(timestamp);
    if (day === this.dateFormat.format(today)) return 'Idag';
    today.setDate(today.getDate() - 1);
    return day === this.dateFormat.format(today) ? 'Igår' : day;
  }
  profileOpen = false;
  gymStep: 'view' | 'edit' | 'confirm' = 'view';
  newGym = '';
  newCity = '';
  newBranch = '';
  private normalized(value: string) {
    return value.trim().replace(/\s+/g, ' ').normalize().toLowerCase();
  }
  editGym() {
    if (!this.me) return;
    this.newGym = this.me.gym;
    this.newCity = this.me.city;
    this.newBranch = this.me.branch;
    this.gymStep = 'edit';
    this.error = '';
    this.gymSaved = false;
  }
  get nameChanged() {
    return !!this.me && this.normalized(this.newGym) !== this.normalized(this.me.gym);
  }

  gymSaved = false;
  savingGym = false;
  get gymLocked() {
    return !!this.me?.nextGymChangeAt && Date.parse(this.me.nextGymChangeAt) > Date.now();
  }
  get sameGym() {
    return (
      !this.me ||
      !this.newGym.trim() ||
      !this.newCity.trim() ||
      !this.newBranch.trim() ||
      (!this.nameChanged &&
        this.normalized(this.newCity) === this.normalized(this.me.city) &&
        this.normalized(this.newBranch) === this.normalized(this.me.branch))
    );
  }
  showMembers() {
    if (!this.me) {
      if (this.register) {
        this.register = false;
        this.error = this.password = '';
      }
      document.querySelector<HTMLInputElement>('[name=email]')?.focus();
      return;
    }
    this.select();
    this.query = '';
    this.matches = false;
    this.onlyUnread = false;
    this.profileOpen = false;
    if (location.hash !== '#chattar') location.hash = 'chattar';
    requestAnimationFrame(() => {
      const list = document.querySelector('aside');
      list?.focus();
      list?.scrollTo(0, 0);
      list?.querySelector('.people')?.scrollTo(0, 0);
    });
  }

  @HostListener('window:hashchange')
  navigateProfile() {
    if (this.panel) this.closePanel();
    this.profileOpen = location.hash === '#profil';
    this.gymStep = 'view';
    this.gymSaved = false;
    this.newGym = '';
    this.error = '';
    if (this.profileOpen) {
      this.select();
      if (this.me) void this.syncProfile();
    }
  }

  private applyProfile(profile: Profile) {
    if (
      this.me?.gym !== profile.gym ||
      this.me?.branch !== profile.branch ||
      this.me?.city !== profile.city ||
      this.me?.nextGymChangeAt !== profile.nextGymChangeAt
    ) {
      this.select();
      this.drafts.clear();
      this.workouts = [];
      this.posts = [];
      if (this.panel) this.closePanel();
      this.members = [];
      this.matches = false;
      this.onlyUnread = false;
      this.query = '';
      this.gymStep = 'view';
      this.newGym = '';
      this.me = profile;
      this.resetRefresh();
      void this.loadWorkouts();
      void this.refresh();
    } else this.me = profile;
  }

  private async syncProfile() {
    const token = this.token;
    try {
      const profile = await this.api<Profile>('user/me');
      if (this.token === token) this.applyProfile(profile);
    } catch (e) {
      if (token === this.token) this.fail(e);
    }
  }

  async changeGym() {
    if (
      this.savingGym ||
      this.gymStep !== 'confirm' ||
      this.sameGym ||
      (this.gymLocked && this.nameChanged)
    )
      return;
    const token = this.token;
    this.error = '';
    this.savingGym = true;
    try {
      const profile = await this.api<Profile>('user/gym', {
        name: this.newGym.trim(),
        city: this.newCity.trim(),
        branch: this.newBranch.trim(),
        confirmed: true,
      });
      if (token !== this.token) return;
      this.applyProfile(profile);
      this.gymSaved = true;
    } catch (e) {
      if (this.token === token) {
        this.fail(e);
        this.gymStep = 'edit';
        await this.syncProfile();
      }
    } finally {
      this.savingGym = false;
    }
  }

  get unreadCount() {
    return this.members.reduce((n, m) => n + m.unreadCount, 0);
  }
  get latest() {
    return this.members.find((m) => m.lastMessage);
  }
  get firstUnread() {
    return this.members.find((m) => m.unreadCount);
  }
  get otherUnread() {
    return this.members.some((m) => m.id !== this.selected?.id && m.unreadCount);
  }

  query = '';
  draft = '';
  messages: Message[] = [];
  more = false;
  page = 1;
  loading = false;
  offline = false;
  private hub?: HubConnection;
  private token = '';
  private timer?: number;

  constructor(zone: NgZone) {
    afterNextRender(() => {
      this.light = localStorage.getItem('gym-theme') === 'light';
      document.documentElement.classList.toggle('light', this.light);
      this.alerts = sessionStorage.getItem('gym-alerts') === 'true';
      this.token = sessionStorage.getItem('gymconnect') || '';
      if (this.token) zone.run(() => void this.open());
    });
  }

  private async api<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
    const token = this.token;
    const response = await fetch('/api/' + path, {
      signal,
      cache: 'no-store',
      method: body ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 401) {
      if (token && this.token === token) this.logout();
      throw Error(token ? 'Logga in igen.' : 'Fel e-postadress eller lösenord.');
    }
    if (!response.ok) {
      const status = response.status;
      if (status === 400 || status === 409) {
        const problem = await response.json().catch(() => null);
        if (problem?.message) throw Error(problem.message);
        if (status === 409) throw Error('E-postadressen används redan. Prova att logga in.');
        if (problem?.errors?.Email) throw Error('Kontrollera e-postadressen.');
        if (path === 'auth/register')
          throw Error(
            'Kontrollera att alla fält är ifyllda och att lösenordet har minst 8 tecken (max 72 byte).',
          );
      }
      if (status === 403) throw Error('Åtkomst nekad (403). Öppna appen på nytt och logga in.');
      if (status === 429) throw Error('För många försök. Vänta en stund och försök igen.');
      const local = ['localhost', '127.0.0.1'].includes(location.hostname);
      if (status === 404 || status === 405 || status >= 500) {
        const hint = local
          ? 'Kontrollera att API:t körs på port 5218 och att PostgreSQL är igång med rätt anslutningssträng och tabeller.'
          : 'Öppna appen på nytt och försök igen om en stund.';
        throw Error('Serverfel (' + status + '). ' + hint);
      }
      throw Error('Begäran nekades (' + status + '). Kontrollera uppgifterna och försök igen.');
    }
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw Error(
        'GymConnect fick inget API-svar. Kontrollera serveradressen och öppna appen igen.',
      );
    }
    return response.json();
  }

  async submit() {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    try {
      if (this.register) {
        const fields = [
          this.firstName,
          this.lastName,
          this.gym.name,
          this.gym.city,
          this.gym.branch,
          this.gym.country,
        ];
        if (fields.some((value) => !value.trim()))
          throw Error('Fyll i namn, gym, område, ort och land.');
        if (this.password.length < 8 || new TextEncoder().encode(this.password).length > 72)
          throw Error('Välj ett lösenord på minst 8 tecken och högst 72 byte.');
      }
      const data = { email: this.email.trim(), password: this.password };
      const result = await this.api<{ accessToken: string }>(
        'auth/' + (this.register ? 'register' : 'login'),
        this.register
          ? { ...data, firstName: this.firstName, lastName: this.lastName, gym: this.gym }
          : data,
      );
      this.password = '';
      this.token = result.accessToken;
      sessionStorage.setItem('gymconnect', this.token);
      await this.open();
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy = false;
    }
  }

  private fail(e: unknown) {
    this.error =
      e instanceof Error && !(e instanceof TypeError)
        ? e.message
        : 'Ingen kontakt med servern. Försök igen.';
  }

  private async open() {
    const token = this.token;
    try {
      const profile = await this.api<Profile>('user/me');
      if (this.token !== token) return;
      this.me = profile;
      if (location.hash === '#profil') this.navigateProfile();
      const hub = (this.hub = new HubConnectionBuilder()
        .withUrl('/hubs/chat', {
          accessTokenFactory: () => token,
          transport: HttpTransportType.LongPolling,
        })
        .withAutomaticReconnect()
        .build());
      hub.on('MembersChanged', () => {
        if (token === this.token) {
          void this.refresh();
          void this.loadWorkouts();
        }
      });
      hub.on('WorkoutsChanged', () => {
        if (token === this.token) void this.loadWorkouts();
      });
      hub.on('Typing', (id: string) => {
        if (token !== this.token || this.selected?.id !== id) return;
        this.typingId = id;
        this.typingUntil = Date.now() + 3200;
        setTimeout(() => {
          if (Date.now() >= this.typingUntil) this.typingId = '';
        }, 3300);
      });
      void this.loadWorkouts();
      hub.on('GymChanged', () => {
        if (this.token === token && !this.savingGym) void this.syncProfile();
      });
      hub.on('ReceiveMessage', (m: Message) => {
        if (this.token !== token) return;
        if (m.receiver.id === this.me?.id) {
          this.notify('Du har fått ett nytt meddelande');
          this.typingId = '';
        }
        if (this.selected && [m.sender.id, m.receiver.id].includes(this.selected.id))
          this.merge([m], true);
        void this.refresh();
      });
      hub.on('MessagesRead', (receipts: Receipt[]) => {
        if (this.token === token) this.received(receipts);
      });
      hub.onreconnecting(() => (this.offline = true));
      hub.onreconnected(() => {
        this.offline = false;
        void this.syncProfile();
        void this.refresh();
        void this.history();
      });
      hub.onclose(() => {
        if (this.hub === hub) this.offline = true;
      });
      this.timer = window.setInterval(() => {
        void this.refresh();
        void this.loadWorkouts();
        if (this.offline) void this.history();
        this.scheduleRead();
      }, 15000);
      await this.refresh();
      if (this.token === token) {
        try {
          await hub.start();
          if (this.hub === hub) void this.refresh();
        } catch {
          if (this.hub === hub) this.offline = true;
        }
      }
    } catch (e) {
      this.fail(e);
      if (!this.me && this.token === token) {
        this.error = 'Du är inloggad, men profilen kunde inte hämtas. ' + this.error;
        this.register = false;
      }
    }
  }

  private resetRefresh() {
    clearTimeout(this.refreshTimer);
    this.refreshState = 'idle';
    this.refreshId++;
  }

  async refresh(manual = false) {
    if (!this.me?.branch) {
      this.resetRefresh();
      this.members = [];
      return;
    }
    if (manual) {
      if (this.refreshState === 'loading') return;
      clearTimeout(this.refreshTimer);
      this.refreshState = 'loading';
    }
    const token = this.token;
    const version = ++this.refreshId;
    try {
      const list = await this.api<Conversation[]>(
        'user/GetAllUsers',
        undefined,
        AbortSignal.timeout(12000),
      );
      if (this.token === token && version === this.refreshId) {
        this.members = list;
        if (this.panel === 'invite')
          this.invitees = this.invitees.filter((id) => list.some((m) => m.id === id));
        if (this.refreshState === 'loading') {
          this.refreshState = 'done';
          this.refreshTimer = window.setTimeout(() => (this.refreshState = 'idle'), 3000);
        } else if (this.refreshState === 'failed') {
          this.refreshState = 'idle';
        }
        if (this.selected && !list.some((m) => m.id === this.selected?.id)) this.select();
        const latest = list.find((m) => m.id === this.selected?.id)?.lastMessage;
        if (latest) {
          const message = this.messages.find((m) => m.id === latest.id);
          if (!message) void this.history();
          else if (latest.readAt && !message.readAt) void this.history();
        }
      }
    } catch (e) {
      if (this.token === token && version === this.refreshId) {
        this.refreshState = 'failed';
      }
    }
  }

  get filtered() {
    const q = this.query.toLowerCase().trim();
    const results = this.members.filter(
      (m) => (!this.onlyUnread || m.unreadCount > 0) && m.fullName.toLowerCase().includes(q),
    );
    return this.matches
      ? results.filter((m) => m.seeking).sort((a, b) => this.score(b) - this.score(a))
      : results;
  }
  get remaining() {
    return this.members.find((m) => m.id === this.selected?.id)?.unreadCount ?? 0;
  }
  async showUnread() {
    const peer = this.selected;
    const find = () => document.querySelector<HTMLElement>('.thread [data-unread]');
    if (!find() && this.more && !this.loading) {
      await this.history(this.page + 1);
      await new Promise((resolve) => setTimeout(resolve));
    }
    if (this.selected === peer) find()?.scrollIntoView({ block: 'center' });
  }

  private received(receipts: Receipt[]) {
    const dates = new Map(receipts.map((r) => [r.id, r.readAt]));
    for (const m of this.messages) m.readAt ??= dates.get(m.id) ?? null;
    void this.refresh();
  }

  @HostListener('document:visibilitychange')
  @HostListener('window:focus')
  @HostListener('window:resize')
  scheduleRead() {
    clearTimeout(this.readTimer);
    if (this.selected && !document.hidden)
      this.readTimer = window.setTimeout(() => void this.readVisible(), 250);
  }
  private async readVisible() {
    const peer = this.selected;
    const thread = document.querySelector<HTMLElement>('.thread');
    if (!peer || !thread || this.panel || document.hidden || !document.hasFocus()) return;
    const rect = thread.getBoundingClientRect();
    const ids: string[] = [];
    for (const el of thread.querySelectorAll<HTMLElement>('[data-unread]')) {
      const box = el.getBoundingClientRect();
      const id = el.dataset['unread']!;
      const visible =
        Math.min(box.bottom, rect.bottom, window.innerHeight) - Math.max(box.top, rect.top, 0);
      if (visible >= Math.min(32, box.height) && box.height > 0 && !this.pending.has(id))
        ids.push(id);
      if (ids.length === 100) break;
    }
    if (!ids.length) return;
    const token = this.token;
    ids.forEach((id) => this.pending.add(id));
    try {
      const receipts = await this.api<Receipt[]>('message/read', {
        senderId: peer.id,
        messageIds: ids,
      });
      if (token === this.token) this.received(receipts);
    } catch (e) {
      if (peer === this.selected) this.fail(e);
    } finally {
      ids.forEach((id) => this.pending.delete(id));
    }
  }

  tone(m: Member) {
    // Keep an avatar's colour when the inbox is sorted or filtered.
    return m.id.charCodeAt(0) % 5;
  }

  initials(m: Member) {
    return m.fullName
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0])
      .join('')
      .toUpperCase();
  }

  select(m?: Member) {
    if (m && m.id === this.selected?.id) return;
    if (this.selected) this.drafts.set(this.selected.id, this.draft);
    if (this.panel === 'peer' || this.panel === 'report' || this.panel === 'block')
      this.closePanel();
    this.image = '';
    this.showTools = false;
    this.typingId = '';
    this.lastTyped = 0;
    this.selected = m ? { ...m } : undefined;
    this.draft = m ? (this.drafts.get(m.id) ?? '') : '';
    this.error = '';
    this.messages = [];
    this.page = 1;
    this.more = this.sending = this.loading = false;
    void this.history();
  }

  async history(page = 1) {
    const peer = this.selected;
    if (!peer || this.loading) return;
    this.loading = true;
    try {
      const batch = await this.api<Message[]>(
        'message/GetConversation?otherUserId=' + peer.id + '&page=' + page,
      );
      if (this.selected !== peer) return;
      if (page >= this.page) {
        this.page = page;
        this.more = batch.length === 20;
      }
      const thread = document.querySelector<HTMLElement>('.thread');
      const height = thread?.scrollHeight ?? 0;
      this.merge(batch, page === 1);
      if (page > 1 && thread)
        setTimeout(() => {
          if (this.selected === peer) thread.scrollTop += thread.scrollHeight - height;
        });
    } catch (e) {
      this.fail(e);
    } finally {
      if (this.selected === peer) this.loading = false;
    }
  }
  private merge(batch: Message[], scroll: boolean) {
    const unique = new Map(this.messages.map((m) => [m.id, m]));
    const count = unique.size;
    const thread = document.querySelector<HTMLElement>('.thread');
    const follow =
      !count ||
      !thread ||
      thread.scrollHeight - thread.scrollTop - thread.clientHeight < 75 ||
      batch[0]?.sender.id === this.me?.id;
    for (const m of batch) {
      m.readAt ??= unique.get(m.id)?.readAt ?? null;
      unique.set(m.id, m);
    }
    this.messages = [...unique.values()].sort(
      (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
    );
    this.scheduleRead();
    if (scroll && follow && unique.size > count) {
      const current = this.selected;
      setTimeout(() => {
        if (this.selected === current)
          document.getElementById('bottom')?.scrollIntoView({ block: 'nearest' });
      });
    }
  }
  async send() {
    const peer = this.selected,
      content = this.draft.trim() || (this.image ? 'Bild' : '');
    if (!peer || !content || this.sending) return;
    this.sending = true;
    this.error = '';
    try {
      const m = await this.api<Message>('message/SendMessage', {
        receiverId: peer.id,
        content,
        image: this.image,
      });
      void this.refresh();
      if (this.drafts.get(peer.id)?.trim() === content) this.drafts.delete(peer.id);
      if (peer === this.selected) {
        this.merge([m], true);
        this.draft = '';
        this.image = '';
        this.showTools = false;
      }
    } catch (e) {
      this.fail(e);
    } finally {
      if (peer === this.selected) this.sending = false;
    }
  }
  logout() {
    this.closePanel();
    this.workoutVersion++;
    this.workouts = [];
    this.alerts = false;
    sessionStorage.removeItem('gym-alerts');
    this.token = '';
    sessionStorage.removeItem('gymconnect');
    this.ngOnDestroy();
    this.me = undefined;
    if (location.hash === '#profil')
      history.replaceState(null, '', location.pathname + location.search);
    this.navigateProfile();
    this.select();
    this.members = [];
    this.drafts.clear();
    this.matches = false;
    this.onlyUnread = false;
    this.query = this.email = this.firstName = this.lastName = '';
    this.gym = { name: '', city: '', branch: '', country: 'Sverige' };
    this.register = this.offline = false;
  }
  ngOnDestroy() {
    this.resetRefresh();
    clearInterval(this.timer);
    clearTimeout(this.readTimer);
    void this.hub?.stop();
    this.hub = undefined;
  }
}
