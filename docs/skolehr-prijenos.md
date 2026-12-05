# Prijenos učenika iz e-Dnevnika skolehr.xyz

U e-Zdravstvu otvorite **Skrbni timovi → Prenesi učenike iz e-Dnevnika**.
Odaberite razred i liječnika školske medicine, pregledajte učenike pa potvrdite
prijenos. Ova razvojna integracija predviđena je za izmišljene podatke.

## Postavljanje veze

1. U repozitoriju `nikolad4487-cell/e-dnevnikskoleme` primijenite migraciju
   `20261205000000_school_health_roster.sql` i objavite poslužitelj na
   `ednevnik.skolehr.xyz`. U njegovim poslužiteljskim postavkama postavite
   `SCHOOL_HEALTH_ROSTER_SCHOOL_ID` na interni ID izvorne škole i
   `SCHOOL_HEALTH_ROSTER_TOKEN` na nasumičan tajni token od najmanje 32 znaka.
2. U bazi e-Zdravstva primijenite migraciju
   `202610290005_skolehr_student_import.sql` i potrebne prethodne migracije.
   U Supabase Edge tajnama postavite `SKOLEHR_ROSTER_TOKEN` na isti token
   i `SKOLEHR_IMPORT_INSTITUTION_ID` na UUID odredišne zdravstvene ustanove.
   Objavite funkciju `skolehr-roster` i frontend e-Zdravstva.

Poslužitelj e-Dnevnika izlaže samo aktivne razrede jedne konfigurirane škole.
Za učenike šalje interni identifikator iz e-Matice, ime, prezime i datum rođenja.
Token ostaje na poslužiteljima. Odredišna funkcija provjerava prijavu i ovlast
nad konfiguriranom ustanovom te ponavlja dohvat prije potvrde prijenosa.

Ponovni prijenos koristi ranije povezani karton. Ako nepovezani karton ima
isto ime, prezime i datum rođenja, prijenos razreda se zaustavlja radi provjere
kartona. Dodavanje liječnika u skrbni tim čuva postojeće dodjele i primarnog
liječnika.
