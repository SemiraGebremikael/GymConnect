import { Component, HostListener, afterNextRender, NgZone, OnDestroy } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HubConnection, HubConnectionBuilder, HttpTransportType } from '@microsoft/signalr';

interface TrainingRequest {
  id: string;
  host: string;
  partner: string | null;
  title: string;
  start: string;
}
interface Workout {
  archived?: boolean;
  invited?: string[];
  remaining?: number;
  unread?: number;
  id: string;
  title: string;
  host: string;
  start: string;
  joined: boolean;
  participants: string[];
}
interface GroupPost {
  unread: boolean;
  seen: boolean;
  image: string;
  isDeparture: boolean;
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
  partnerGoal = '';
  partnerTime = '';
  readonly goals = ['Styrketräning', 'Kondition', 'Rörlighet', 'Gruppträning', 'Allsidig träning'];
  readonly times = ['Morgon', 'Lunch', 'Eftermiddag', 'Kväll', 'Helg'];
  readonly preferenceKeys = ['goal', 'level', 'schedule'] as const;
  workouts: Workout[] = [];
  pendingResponse?: Workout;
  group?: Workout;
  groupError = '';
  groupImage = '';
  groupTools = false;
  groupLoading = false;
  posting = false;
  private readingGroup = false;
  private groupReadTimer?: number;
  private groupDrafts = new Map<string, string>();
  posts: GroupPost[] = [];
  postText = '';
  inviteTarget?: Workout;
  invitees: string[] = [];
  title = '';
  start = '';
  private workoutVersion = 0;
  private postVersion = 0;
  private modalVersion = 0;
  get currentPeer() {
    return this.members.find((m) => m.id === this.selected?.id) ?? this.selected;
  }
  started(start: string) {
    return Date.parse(start) <= Date.now();
  }
  get pendingWorkouts() {
    return this.workouts.filter((w) => !w.joined && !this.started(w.start)).length;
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

  openPanel(panel: string, target?: Workout) {
    this.inviteTarget = target;
    this.modalVersion++;
    this.pendingResponse = undefined;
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
    if (panel === 'workouts' || panel === 'participants') {
      void this.loadWorkouts();
    }
    if (panel === 'invite') {
      this.invitees = !target && this.selected ? [this.selected.id] : [];
      this.title = this.start = '';
    }
    this.dialog?.showModal();
    this.dialog?.scrollTo(0, 0);
  }
  closePanel() {
    this.modalVersion++;
    this.pendingResponse = undefined;
    this.dialog?.close();
    this.panel = this.secret = this.code = this.reason = '';
    this.scheduleRead();
    this.form = {};
    this.blocks = [];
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
      groupId = this.group?.id,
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
          if (!profile && groupId && groupId === this.group?.id) {
            this.groupImage = value;
            this.groupError = '';
          }
          if (!profile && !groupId && !this.group && peer === this.selected) this.image = value;
          this.panelError = this.error = '';
          return;
        }
      }
      throw Error();
    } catch {
      const msg = 'Välj en mindre JPG-, PNG- eller WebP-bild (max 8 MB).';
      if (groupId && groupId === this.group?.id) this.groupError = msg;
      else if (profile) this.panelError = msg;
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
  showProfiles = false;
  requests: TrainingRequest[] = [];
  requestTitle = '';
  requestStart = '';
  requestError = '';
  requestNotice = '';
  requestBusy = false;
  requestToCancel?: TrainingRequest;
  private requestVersion = 0;

  private clearRequests() {
    this.requestVersion++;
    this.requests = [];
    this.showProfiles = false;
    this.requestNotice = this.requestError = '';
    this.requestToCancel = undefined;
  }
  async loadRequests() {
    const version = ++this.requestVersion;
    if (!this.me?.branch) return;
    try {
      const current = await this.api<TrainingRequest[]>('training-requests');
      if (version !== this.requestVersion) return;
      if (
        current.some(
          (r) =>
            r.host === this.me?.id &&
            r.partner &&
            this.requests.some((old) => old.id === r.id && !old.partner),
        )
      ) {
        this.requestNotice = 'Du har fått en träningspartner!';
        this.notify(this.requestNotice);
      }
      if (
        this.requests.some(
          (old) =>
            old.partner &&
            Date.parse(old.start) > Date.now() &&
            !current.some((r) => r.id === old.id),
        )
      ) {
        this.requestNotice = 'Ett bokat pass har avbokats.';
      }
      if (!current.length && this.requests.some((r) => this.started(r.start)))
        this.requestNotice = '';
      this.requests = current;
      if (current.some((r) => (r.partner || r.host !== this.me?.id) && !this.requestPerson(r)))
        void this.refresh();
      this.requestError = '';
    } catch {
      if (version === this.requestVersion)
        this.requestError = 'Kunde inte hämta träningsförfrågningar.';
    }
  }

  requestPerson(r: TrainingRequest) {
    const id = r.host === this.me?.id ? r.partner : r.host;
    return this.members.find((m) => m.id === id);
  }

  newRequest() {
    this.requestTitle = this.requestStart = '';
    this.openPanel('new-request');
  }

  publishRequest() {
    void this.perform(async () => {
      const start = new Date(this.requestStart);
      if (!Number.isFinite(start.getTime()) || start.getTime() <= Date.now())
        throw Error('Välj ett datum och en tid i framtiden.');
      const version = this.modalVersion;
      await this.api('training-requests', {
        title: this.requestTitle.trim(),
        start: start.toISOString(),
      });
      if (version !== this.modalVersion) return;
      this.closePanel();
      this.showProfiles = false;
      this.requestNotice = 'Din förfrågan är publicerad.';
      await this.loadRequests();
    });
  }

  async acceptRequest(r: TrainingRequest) {
    if (this.requestBusy) return;
    this.requestBusy = true;
    const token = this.token;
    this.requestNotice = '';
    try {
      await this.api('training-requests/' + r.id + '/accept', {});
      if (token === this.token)
        this.requestNotice = 'Ni ska träna tillsammans! Öppna chatten för att bestämma var ni ses.';
    } catch (e) {
      if (token === this.token)
        this.requestNotice =
          e instanceof Error && !(e instanceof TypeError)
            ? e.message
            : 'Kunde inte boka platsen. Försök igen.';
    } finally {
      if (token === this.token) await this.loadRequests();
      this.requestBusy = false;
    }
  }

  cancelRequest(r: TrainingRequest) {
    void this.perform(async () => {
      const version = this.modalVersion;
      await this.api('training-requests/' + r.id + '/cancel', {});
      if (version !== this.modalVersion) return;
      this.closePanel();
      this.requestNotice = r.partner ? 'Passet är avbokat.' : 'Förfrågan är borttagen.';
      await this.loadRequests();
    });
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
      const chat = location.hash.startsWith('#grupp/') ? location.hash.slice(7) : '';
      const rows = await this.api<Workout[]>(
        chat ? 'workouts?chat=' + encodeURIComponent(chat) : 'workouts',
      );
      const list = rows.filter((w) => !w.archived);
      if (version !== this.workoutVersion) return;
      const previous = this.workouts;
      this.workouts = list;
      if (
        list.some(
          (w) => !w.joined && !this.started(w.start) && !previous.some((old) => old.id === w.id),
        )
      )
        this.notify('Ny inbjudan till ett träningspass');
      if (
        list.some(
          (w) =>
            (w.unread ?? 0) > (previous.find((old) => old.id === w.id)?.unread ?? 0) &&
            previous.some((old) => old.id === w.id),
        )
      )
        this.notify('Nytt meddelande i en gruppchatt');
      this.syncGroup(rows);
    } catch {
      if (this.panel === 'workouts') this.panelError = 'Kunde inte hämta passen.';
      if (this.group) this.groupError = 'Kunde inte uppdatera passet.';
    }
  }
  canInviteMore(w: Workout) {
    return w.host === this.me?.id && !this.started(w.start) && (w.remaining ?? 0) > 0;
  }
  get availableMembers() {
    const target = this.inviteTarget;
    return target
      ? this.members.filter(
          (m) => !target.invited?.includes(m.id) && !target.participants.includes(m.id),
        )
      : this.members;
  }
  toggleInvite(id: string) {
    this.invitees = this.invitees.includes(id)
      ? this.invitees.filter((i) => i !== id)
      : [...this.invitees, id];
  }
  invite() {
    void this.perform(async () => {
      const target = this.inviteTarget;
      const version = this.modalVersion;
      if (target) {
        await this.api('workouts/' + target.id + '/invite', { members: this.invitees });
      } else
        await this.api('workouts', {
          members: this.invitees,
          title: this.title,
          start: new Date(this.start).toISOString(),
        });
      if (version !== this.modalVersion) return;
      this.openPanel('workouts');
      this.notice = target
        ? 'Inbjudan skickad till ' + this.invitees.length + ' för passet ' + target.title + '.'
        : 'Inbjudan skickad.';
    });
  }
  confirmResponse(w: Workout) {
    this.openPanel('confirm-workout');
    this.pendingResponse = w;
  }

  respond(w: Workout, join: boolean) {
    if (!join && this.pendingResponse?.id !== w.id) return;
    const version = this.modalVersion;
    const message = join
      ? 'Du har tackat ja'
      : w.host === this.me?.id
        ? 'Du har ställt in passet'
        : w.joined
          ? 'Du har lämnat passet'
          : 'Du har tackat nej';
    void this.perform(async () => {
      await this.api('workouts/' + w.id + '/answer', { join });
      if (version !== this.modalVersion) return;
      if (!join) this.workouts = this.workouts.filter((item) => item.id !== w.id);
      this.openPanel('workouts');
      this.notice = message + ' · ' + w.title;
    });
  }
  get groupUnread() {
    return this.workouts.reduce((sum, w) => sum + (w.unread ?? 0), 0);
  }
  groupMember(id: string): Member {
    return (
      (id === this.me?.id ? this.me : this.members.find((m) => m.id === id)) ?? {
        id,
        fullName: 'Tidigare medlem',
      }
    );
  }
  openGroup(w: Workout) {
    if (!w.joined) return;
    this.closePanel();
    if (location.hash === '#grupp/' + w.id) this.navigateProfile();
    else location.hash = 'grupp/' + w.id;
  }
  backToWorkouts() {
    history.replaceState(history.state, '', '#chattar');
    this.exitGroup();
    this.openPanel('workouts');
  }
  private exitGroup() {
    if (this.group) this.groupDrafts.set(this.group.id, this.postText);
    this.postVersion++;
    this.group = undefined;
    this.posts = [];
    this.postText = this.groupError = this.groupImage = '';
    this.groupTools = this.posting = this.groupLoading = false;
    clearTimeout(this.groupReadTimer);
  }
  private syncGroup(rows: Workout[]) {
    if (!location.hash.startsWith('#grupp/')) return;
    const id = location.hash.slice(7);
    const workout = rows.find((w) => w.id === id && w.joined);
    if (!workout) {
      this.backToWorkouts();
      this.panelError = 'Du har inte längre tillgång till gruppchatten.';
      return;
    }
    if (this.group?.id !== id) {
      this.exitGroup();
      this.select();
      this.postText = this.groupDrafts.get(id) ?? '';
      this.groupLoading = true;
    }
    if (
      workout.participants.some((i) => i !== this.me?.id && !this.members.some((m) => m.id === i))
    )
      void this.refresh();
    this.group = workout;
    void this.loadPosts(id);
  }
  async loadPosts(id: string) {
    const version = ++this.postVersion;
    try {
      const posts = await this.api<GroupPost[]>('workouts/' + id + '/posts');
      if (this.group?.id !== id || version !== this.postVersion) return;
      const thread = document.querySelector<HTMLElement>('.group-stream');
      const first = this.groupLoading || !this.posts.length;
      const follow =
        first ||
        !thread ||
        thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80 ||
        posts.at(-1)?.author === this.me?.id;
      const changed = posts.at(-1)?.id !== this.posts.at(-1)?.id;
      this.posts = posts;
      this.groupError = '';
      requestAnimationFrame(() => {
        if (this.group?.id !== id) return;
        const stream = document.querySelector<HTMLElement>('.group-stream');
        if (stream && changed && follow) {
          const unread = first && stream.querySelector<HTMLElement>('[data-group-unread]');
          if (unread) unread.scrollIntoView({ block: 'start' });
          else stream.scrollTop = stream.scrollHeight;
        }
        this.scheduleGroupRead();
      });
    } catch {
      if (this.group?.id === id && version === this.postVersion)
        this.groupError = 'Kunde inte hämta gruppchatten.';
    } finally {
      if (version === this.postVersion) this.groupLoading = false;
    }
  }
  scheduleGroupRead() {
    clearTimeout(this.groupReadTimer);
    if (this.group && !this.panel && !document.hidden)
      this.groupReadTimer = window.setTimeout(() => void this.readGroup(), 250);
  }
  private async readGroup() {
    const id = this.group?.id;
    const stream = document.querySelector<HTMLElement>('.group-stream');
    if (
      !stream ||
      !id ||
      this.panel ||
      document.hidden ||
      !document.hasFocus() ||
      this.readingGroup
    )
      return;
    const area = stream.getBoundingClientRect();
    const postIds = Array.from(stream.querySelectorAll<HTMLElement>('[data-group-unread]'))
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return (
          Math.min(box.bottom, area.bottom, window.innerHeight) - Math.max(box.top, area.top, 0) >=
          Math.min(32, box.height)
        );
      })
      .map((el) => el.dataset['groupUnread']);
    if (!postIds.length) return;
    this.readingGroup = true;
    try {
      const ids = await this.api<string[]>('workouts/' + id + '/read', { postIds });
      if (this.group?.id === id) {
        for (const post of this.posts) if (ids.includes(post.id)) post.unread = false;
        void this.loadWorkouts();
      }
    } catch {
      /* The next refresh retries while the message is visible. */
    } finally {
      this.readingGroup = false;
    }
  }
  async sendPost() {
    const id = this.group?.id,
      text = this.postText.trim(),
      image = this.groupImage;
    if (!id || this.posting || (!text && !image)) return;
    this.posting = true;
    this.groupError = '';
    try {
      await this.api('workouts/' + id + '/posts', { text, image });
      if (this.group?.id === id) {
        this.postText = this.groupImage = '';
        this.groupTools = false;
        await this.loadPosts(id);
      }
    } catch {
      if (this.group?.id === id) this.groupError = 'Kunde inte skicka meddelandet. Försök igen.';
    } finally {
      if (this.group?.id === id) this.posting = false;
    }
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
  showMembers(partners = false) {
    if (!this.me) {
      if (this.register) {
        this.register = false;
        this.error = this.password = '';
      }
      document.querySelector<HTMLInputElement>('[name=email]')?.focus();
      return;
    }
    this.exitGroup();
    this.select();
    this.query = '';
    this.matches = partners;
    this.onlyUnread = false;
    this.profileOpen = false;
    const destination = partners ? '#traningspartner' : '#chattar';
    const alreadyThere = location.hash === destination;
    if (!alreadyThere) location.hash = destination;
    if (partners) {
      this.showProfiles = false;
      if (alreadyThere) void this.loadRequests();
      return;
    }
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
    if (!location.hash.startsWith('#grupp/')) this.exitGroup();
    else if (this.me) {
      // A member may have joined since the workout list was opened.
      void this.loadWorkouts();
    }
    this.matches = !!this.me?.branch && location.hash === '#traningspartner';
    if (this.matches) {
      this.select();
      void this.loadRequests();
    }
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
      this.exitGroup();
      this.groupDrafts.clear();
      if (location.hash.startsWith('#grupp/')) history.replaceState(null, '', '#chattar');
      this.workouts = [];
      this.clearRequests();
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
      if (location.hash === '#profil' || location.hash === '#traningspartner')
        this.navigateProfile();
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
          void this.loadRequests();
          void this.loadWorkouts();
        }
      });
      hub.on('TrainingRequestsChanged', () => {
        if (token === this.token) void this.loadRequests();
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
        if (this.matches) void this.loadRequests();
        void this.loadWorkouts();
        void this.syncProfile();
        void this.refresh();
        void this.history();
      });
      hub.onclose(() => {
        if (this.hub === hub) this.offline = true;
      });
      this.timer = window.setInterval(() => {
        void this.refresh();
        if (this.matches) void this.loadRequests();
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
    return results;
  }
  get partners() {
    return this.members
      .filter(
        (m) =>
          m.seeking &&
          (!this.partnerGoal || m.goal === this.partnerGoal) &&
          (!this.partnerTime || m.schedule === this.partnerTime),
      )
      .sort((a, b) => this.score(b) - this.score(a) || a.fullName.localeCompare(b.fullName, 'sv'));
  }
  chatWithPartner(m: Member) {
    this.showMembers();
    this.select(m);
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
  refreshActiveGroup() {
    if (document.hidden || !document.hasFocus()) return;
    if (this.group || this.panel === 'workouts') void this.loadWorkouts();
    if (this.matches) void this.loadRequests();
  }

  @HostListener('document:visibilitychange')
  @HostListener('window:focus')
  @HostListener('window:resize')
  scheduleRead() {
    this.scheduleGroupRead();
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
    this.clearRequests();
    this.alerts = false;
    sessionStorage.removeItem('gym-alerts');
    this.token = '';
    sessionStorage.removeItem('gymconnect');
    this.ngOnDestroy();
    this.me = undefined;
    this.exitGroup();
    this.groupDrafts.clear();
    if (
      location.hash === '#profil' ||
      location.hash === '#traningspartner' ||
      location.hash.startsWith('#grupp/')
    )
      history.replaceState(null, '', location.pathname + location.search);
    this.navigateProfile();
    this.select();
    this.members = [];
    this.drafts.clear();
    this.matches = false;
    this.onlyUnread = false;
    this.partnerGoal = this.partnerTime = '';
    this.query = this.email = this.firstName = this.lastName = '';
    this.gym = { name: '', city: '', branch: '', country: 'Sverige' };
    this.register = this.offline = false;
  }
  ngOnDestroy() {
    this.resetRefresh();
    clearInterval(this.timer);
    clearTimeout(this.groupReadTimer);
    clearTimeout(this.readTimer);
    void this.hub?.stop();
    this.hub = undefined;
  }
}
