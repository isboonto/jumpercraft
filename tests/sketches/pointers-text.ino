void show(const char* p) { Serial.println(p + 2); Serial.println(*p); Serial.println(*(p + 1)); Serial.println(p[1]); }
int count(const char* s) { int n = 0; while (*s) { n++; s++; } return n; }
void up(char* s) { for (int i = 0; s[i]; i++) if (s[i] >= 'a' && s[i] <= 'z') s[i] -= 32; }
void setup() { Serial.begin(9600); char b[16] = "set42"; Serial.println(atoi(b + 3)); Serial.println(b + 1); show(b); Serial.println(count(b)); up(b); Serial.println(b); strcpy(b + 3, "99"); Serial.println(b); Serial.println(strlen(b + 1)); Serial.println(atoi(&b[3])); char* p = strchr(b, '9'); if (p) Serial.println(p); if (strstr(b, "zz") == NULL) Serial.println("none"); char* e = b + strlen(b); *e = '!'; e[1] = 0; Serial.println(b); if (strcmp(b, "SET99!") == 0) Serial.println("same"); Serial.println(b[0] == 'S'); sprintf(b + 3, "%d", 7); Serial.println(b); Serial.println("#END"); }
void loop() {}
