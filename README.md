# GymConnect

Medlemmar anger gym eller kedja, område, ort och land. Alla fyra uppgifter måste stämma överens för att se varandra och chatta. Stora och små bokstäver samt extra mellanslag saknar betydelse. Ort och område anges som fritext utan förslag.

Gymtillhörigheten är självrapporterad. Vem som helst som anger samma uppgifter kan se namnen på medlemmarna. Meddelanden sparas i PostgreSQL och är tillgängliga för de två deltagarna via API:t. Appen visar ingen platsdata eller närvaro på gymmet.

## Lokal utveckling

Använd .NET 8, PostgreSQL och Node.js 22.12+ eller 24. Ange anslutningssträngen i miljövariabeln `ConnectionStrings__DefaultConnection` i API-terminalen.

```sh
cd GymConnect.Api
dotnet tool restore
dotnet ef database update
dotnet run --no-launch-profile --urls http://127.0.0.1:5218
```

I en andra terminal från projektroten kör du

```sh
cd GymConnect.frontend/Gymconnect
npm ci
npm start
```

Öppna http://localhost:4200. Testa med två konton i separata webbläsarfönster. Använd samma gym, ort och land. Välj Uppdatera för att visa nya medlemmar direkt.

## Tester

Kör `npm run build` och `npm test -- --watch=false --browsers=ChromeHeadless` i frontendmappen. Kör `node tests/chat.mjs` från projektroten med API:t igång mot en separat testdatabas. Testet skapar konton och meddelanden som ligger kvar.

## Drift

Använd HTTPS och vidarebefordra /api och /hubs till API:t på samma domän. Tillåt långa HTTP-anrop för SignalR. Skydda ASP.NET Core Data Protection-nycklarna och spara dem mellan omstarter. Inloggningen gäller i åtta timmar i den aktuella fliken. Tidigare klienter som skickade användar-ID utan inloggning behöver uppdateras samtidigt.

Bakgrundsbild från [Unsplash](https://images.unsplash.com/photo-1534438327276-14e5300c3a48). Barlow Condensed distribueras med licensen i public/barlow-license.txt.

## Läskvitton och inkorg

Kör `dotnet ef database update` i GymConnect.Api före uppdateringen. Migreringen MessageReadReceipts lägger till read_at i PostgreSQL. Äldre meddelanden saknar tidigare visningstid och räknas därför som olästa tills mottagaren visar dem i den nya versionen.

Den senaste konversationen visas först. Inuti en konversation visas nyaste meddelandet längst ned. Den gröna pricken och antalet visar hur många meddelanden du har kvar att läsa. Ej sett och Läst visar om mottagaren har öppnat ditt senaste meddelande. Med filtret Olästa kan du visa bara de konversationerna. Tryck på antalet olästa i chatten för att hoppa till ett oläst meddelande. Om det finns äldre meddelanden kan du ladda dem med Visa äldre meddelanden.

Läst anger den första gången meddelandet syntes i mottagarens aktiva chatt. Tiden lagras i UTC och visas i webbläsarens lokala tidszon. En visning bekräftar inte att personen läst texten. Utkast sparas i minnet när du byter chatt och rensas när du loggar ut eller laddar om sidan.

## Min profil och gymbyte

Klicka på ditt namn eller dina initialer i sidhuvudet för att öppna Min profil. Välj Ändra uppgifter. Spara ändrar ort och område direkt. Vid namnbyte behöver du även bekräfta. Landet behålls.

Bara ett ändrat gymnamn startar en spärr på tre kalendermånader. Ort och område kan ändras när som helst och påverkar inte spärrdatumet. Befintliga spärrdatum för gymnamnet behålls. Servern beräknar datumet i UTC och profilen visar lokal tid. Gamla meddelanden sparas men är bara tillgängliga mellan personer på samma område.

Kör `dotnet ef database update` i GymConnect.Api före start så att även migreringen GymBranch installeras. Äldre konton behöver välja område innan medlemslistan och chattarna blir tillgängliga. Att fylla i ett saknat område på samma gym och ort ändrar inte datumet för nästa möjliga byte.

## Gemenskap och kontosäkerhet

Uppdatera databasen med `dotnet ef database update` innan du startar den nya versionen. Migreringen Community kräver PostgreSQL. Tidigare sessioner behöver logga in igen. Starta frontend och API från samma version.

På Hitta träningspartner kan du publicera en träningsförfrågan med aktivitet, datum och lokal tid. Den visas för medlemmar på samma gym och i samma område, med hänsyn till blockeringar. Den första som tackar ja får platsen. Därefter ser bara ni två bokningen och kan öppna er privata chatt. Båda kan avboka. Både träningsförfrågningar och gruppass visas hela passdagen och försvinner från listorna vid nästa midnatt svensk tid. Det går att tacka ja fram till starttiden. Chatthistoriken sparas. Förfrågningar tas bort vid gymbyte eller radering av ett deltagande konto.

Under Min profil kan du spara presentation, bild, mål, nivå och träningstid. Sidan Hitta träningspartner visar dem som frivilligt söker sällskap. Filtrera på mål och träningstid. Gemensamma val markeras med en bock och de som har flest gemensamma val visas först. Onlinestatus är avstängd från början och bygger på aktivitet i appen de senaste 45 sekunderna. Webbläsarnotiser kräver tillstånd och en öppen bakgrundsflik.

Tryck på namnet i en privat chatt för att öppna profilen, rapportera eller blockera. Båda deltagarnas åtkomst till direktmeddelanden spärras vid blockering. Rapporter finns i PostgreSQL-tabellen `"Actions"` där `"Block" = false`. De behöver granskas manuellt av behörig personal. Bestäm ansvarig, kontaktväg och gallringstid och komplettera integritetsinformationen före offentlig lansering.

Gruppchatten öppnas på en egen sida. Gruppträning visar antalet olästa meddelanden bland de 100 senaste synliga inläggen i varje grupp. När minst en annan deltagare har haft meddelandet synligt i en aktiv chatt visas ”✓✓ Läst” för avsändaren. När en deltagare lämnar passet visas en tidsstämplad notis i chatten. Den som tackar nej till en inbjudan syns inte i chatten.

Gruppträning stöder upp till 20 inbjudna per pass. Bara värden kan välja ”Bjud in fler” på ett befintligt pass innan det startar. Medlemmar som redan är inbjudna eller deltar visas inte i urvalet. Endast deltagare som tackat ja och värden har tillgång till gruppchatten. De 100 senaste synliga inläggen visas. Blockeringar och gymgränser gäller även här. Inställda pass och deras gruppinlägg tas bort. Konto­borttagning tar även bort privata meddelanden, egna gruppinlägg, egna pass och kopplade rapporter.

### E-post

Ange följande miljövariabler i driftmiljöns hemlighetshanterare. Spara aldrig lösenord eller koder i Git.

- `Mail__Host`, `Mail__Port` (standard 587), `Mail__From`, `Mail__User` och `Mail__Password` för SMTP med STARTTLS.
- Bara för lokala tester kan en SMTP-mottagare på 127.0.0.1 användas utan TLS i Development.

Glömt lösenord och verifiering av e-post använder en engångskod per konto. Koden gäller i 15 minuter och kan ersättas efter en minut. Lösenordsbyte avslutar tidigare sessioner. Utan SMTP visas ett meddelande om att e-posttjänsten inte är ansluten.

### Alternativa stavningar av områden

Använd `AreaAliases__<nyckel>` med det officiella områdesnamnet som värde när två stavningar säkert avser samma anläggning. Alias gäller vid registrering och ändring av gymuppgifter. Befintliga profiler ändras inte automatiskt.

Nyckeln är SHA-256 av gymnamn, område, ort och land i den ordningen. Normalisera varje fält med MemberQueries.Clean, konvertera till gemener med ToLowerInvariant och URL-koda med Uri.EscapeDataString innan fälten sammanfogas med ett lodrätt streck. Använd UTF-8 och versala hexadecimala tecken för hashvärdet. Exempel på nyckelberäkning för SATS i Sigma, Upplands Väsby.

```sh
printf '%s' 'sats|sigma|upplands%20v%C3%A4sby|sverige' | sha256sum | cut -d' ' -f1 | tr a-f A-F
```
