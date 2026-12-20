# Ishaan

Ishaan is a Hindi/English matchmaking application for Porwad Jain families. It helps members find candidate profiles, review biodatas, identify named family representatives, and explore recorded family connections.

The shared website, Android, and iPhone source lives in [apps/ishaan](apps/ishaan). It uses Expo, React Native, and React Native Web. See the [application README](apps/ishaan/README.md) for setup, available journeys, and current integration limits.

All demonstration people, contact details, illustrated portraits, and generated sample biodatas are fictional. Private source biodatas, photographed event forms, and family requirement notes are excluded from this public repository.

## Development

Use Node.js 24.14.0 or later in the Node 24 release line. From `apps/ishaan`:

```sh
npm ci
npm run web
```

The application README explains local service setup and validation. GitHub Actions checks the committed source with locked dependencies, TypeScript, domain and server tests, and a web export. It does not deploy production services or publish mobile-store binaries.

## Project notes

- [Team roles and review process](project-docs/team.md)
- [Phase two scope and implementation status](project-docs/phase-two.md)
- [Phase three connected member journeys](project-docs/phase-three.md)
- [Phase four photos and biodata review](project-docs/phase-four.md)
- [Phase five recorded family connections](project-docs/phase-five.md)
- [Hindi display, candidate-first interests and private notifications](project-docs/hindi-inbox-notifications.md)
- [Short replies after mutual interest](project-docs/short-replies.md)

The priority is searchable biodata and candidate-approved family management. The family network grows from confirmed member information. The historical community telephone directory, address lookup, and mapping directions remain later work.
