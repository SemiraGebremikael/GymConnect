# GymConnect

Medlemmar registrerar sin anläggning, ort och sitt land. Alla tre uppgifterna ska stämma överens för att två personer ska se varandra och kunna chatta. Stora och små bokstäver spelar ingen roll. Ange anläggningens namn, exempelvis SATS Odenplan, för att skilja filialer i samma stad åt.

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
