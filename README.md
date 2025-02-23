# spotixit

Catchy line to make your panties wet.

## Description 



<!-- https://code.visualstudio.com/docs/languages/markdown - markdown vscode -->
<!-- SHift⌘V for preview -->
I have an idea for my own web game: it's a symbiosis of Dixit and Guess Song. The flow for the end user is simple:  
1. you log in into your spotify account on my webpage  
2. you share the link / code on th new game settings / room wit you friends (like kahoot or jackbox)  
3. when all players picked their usernames and ready, each of them select N songs. They are added to a new list created via spotify api by the main user account, and the information who proposed a song is stored in the webapp.  
4. once playlist is creating, we're entering the play phase. on a small player the song will be played, and there would be buttons corresponding to each player in the playlist. up until the end of the song you can change your vote, after - it is closed. then you calculate points, like in a Dixit (you don't want your song to be guessed by none/all of players).  

## System

### Design

> *(Design System is in the project's [Figma](https://www.figma.com/design/iToC0Lvy0uo0Q3B53Cq9Pf/spotify_dixit_game?node-id=0-1&t=csbXr3X1ir2KVOfz-1))*

### Architecture

!["C4 diagram of the service"](stuff/img/c4diagram.png)

### MVP 

- User login via Spotify API.
- Room creation and sharing.
- Playlist creation from users' song choices.
- A basic voting system.

### Plan  

1. Environment & Backen API
    a. Setup Django & DRF  
    b. Database Models  
    c. Expose API with Django REST Framework (DRF)  
2. Frontend  
    a. Set up Vue  
    b. Build Login & Room Management
3. WebSockets for Voting System  
4. Playlist Creation  